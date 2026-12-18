package analytics

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/pkg/errors"

	"github.com/usememos/memos/internal/clientip"
	"github.com/usememos/memos/internal/httphandler"
	"github.com/usememos/memos/internal/profile"
	"github.com/usememos/memos/store"
)

const (
	analyticsFilename = "blog_analytics.json"
	visitCooldown     = 10 * time.Minute
	flushInterval     = 5 * time.Second
	maxVisitBodyBytes = 4096
	maxTrackedUV      = 200000
	maxRecentHits     = 10000
	maxDailyBuckets   = 366
)

var botUserAgentTokens = []string{
	"bot",
	"spider",
	"crawl",
	"slurp",
	"curl/",
	"wget/",
	"python-requests",
	"go-http-client",
	"headlesschrome",
	"lighthouse",
	"pagespeed",
	"uptimerobot",
	"pingdom",
	"facebookexternalhit",
	"whatsapp",
	"telegrambot",
	"discordbot",
	"bytespider",
	"petalbot",
	"semrush",
	"ahrefs",
	"yandex",
	"baiduspider",
}

// DailyStat holds page view and unique visitor totals for a single calendar date.
type DailyStat struct {
	PV int64 `json:"pv"`
	UV int64 `json:"uv"`
}

// Summary is the public analytics payload returned to the blog UI.
type Summary struct {
	TotalPV   int64            `json:"totalPv"`
	TotalUV   int64            `json:"totalUv"`
	TodayPV   int64            `json:"todayPv"`
	TodayUV   int64            `json:"todayUv"`
	MemoViews map[string]int64 `json:"memoViews"`
}

type visitRequest struct {
	Path    string `json:"path"`
	MemoUID string `json:"memoUid"`
}

type persistedState struct {
	TotalPV       int64                 `json:"totalPv"`
	TotalUV       int64                 `json:"totalUv"`
	Daily         map[string]*DailyStat `json:"daily"`
	MemoViews     map[string]int64      `json:"memoViews"`
	AllVisitors   []string              `json:"allVisitors,omitempty"`
	TodayDate     string                `json:"todayDate,omitempty"`
	TodayVisitors []string              `json:"todayVisitors,omitempty"`
}

// Service tracks privacy-preserving blog visitor counts (PV/UV) and per-memo view counts.
type Service struct {
	store    *store.Store
	secret   string
	filePath string
	nowFn    func() time.Time

	mu            sync.RWMutex
	totalPV       int64
	totalUV       int64
	daily         map[string]*DailyStat
	memoViews     map[string]int64
	allVisitors   map[string]struct{}
	todayDate     string
	todayVisitors map[string]struct{}
	recentHits    map[string]time.Time
	dirty         bool
	flushTimer    *time.Timer
}

// NewService constructs an analytics service backed by an atomic JSON file in profile.Data.
func NewService(prof *profile.Profile, st *store.Store, secret string) *Service {
	var fp string
	if prof != nil && strings.TrimSpace(prof.Data) != "" {
		fp = filepath.Join(prof.Data, analyticsFilename)
	}
	s := &Service{
		store:         st,
		secret:        secret,
		filePath:      fp,
		nowFn:         time.Now,
		daily:         make(map[string]*DailyStat),
		memoViews:     make(map[string]int64),
		allVisitors:   make(map[string]struct{}),
		todayVisitors: make(map[string]struct{}),
		recentHits:    make(map[string]time.Time),
	}
	s.loadFromDisk()
	return s
}

// RegisterRoutes mounts the public analytics read and beacon endpoints onto mux.
func (s *Service) RegisterRoutes(mux *http.ServeMux) {
	mux.Handle("/analytics/summary", httphandler.GET(httphandler.Func(s.handleSummary), nil))
	mux.Handle("/analytics/visit", httphandler.Func(s.handleVisit))
}

// Close stops any pending timer and flushes pending changes to disk.
func (s *Service) Close() {
	s.mu.Lock()
	if s.flushTimer != nil {
		s.flushTimer.Stop()
		s.flushTimer = nil
	}
	dirty := s.dirty
	s.mu.Unlock()
	if dirty {
		if err := s.Flush(); err != nil {
			slog.Warn("failed to flush blog analytics on shutdown", slog.String("error", err.Error()))
		}
	}
}

// Summary returns a snapshot of the current site PV/UV and per-memo view counts.
func (s *Service) Summary() Summary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.summaryLocked(s.todayKey(s.nowFn()))
}

func (s *Service) summaryLocked(today string) Summary {
	var todayPV, todayUV int64
	if ds, ok := s.daily[today]; ok && ds != nil {
		todayPV = ds.PV
		todayUV = ds.UV
	}
	views := make(map[string]int64, len(s.memoViews))
	for k, v := range s.memoViews {
		views[k] = v
	}
	return Summary{
		TotalPV:   s.totalPV,
		TotalUV:   s.totalUV,
		TodayPV:   todayPV,
		TodayUV:   todayUV,
		MemoViews: views,
	}
}

// RecordVisit records a page or memo view with bot filtering and per-visitor cooldown dedup.
func (s *Service) RecordVisit(ctx context.Context, visitorIP, userAgent, visitPath, memoUID string) Summary {
	if isBotUserAgent(userAgent) {
		return s.Summary()
	}

	cleanUID := strings.TrimSpace(memoUID)
	if cleanUID != "" && !isValidMemoUID(cleanUID) {
		cleanUID = ""
	}
	if cleanUID != "" && !s.isKnownOrExistingMemo(ctx, cleanUID) {
		cleanUID = ""
	}

	cleanPath := normalizeVisitPath(visitPath)
	visitorHash := s.hashVisitor(visitorIP, userAgent)
	now := s.nowFn()
	today := s.todayKey(now)

	dedupTarget := "path:" + cleanPath
	if cleanUID != "" {
		dedupTarget = "memo:" + cleanUID
	}
	dedupKey := visitorHash + "|" + dedupTarget

	s.mu.Lock()
	defer s.mu.Unlock()

	if s.todayDate != today {
		s.todayDate = today
		s.todayVisitors = make(map[string]struct{})
	}

	if lastHit, ok := s.recentHits[dedupKey]; ok && now.Sub(lastHit) < visitCooldown {
		return s.summaryLocked(today)
	}
	s.pruneRecentHitsLocked(now)
	s.recentHits[dedupKey] = now

	s.totalPV++
	ds := s.daily[today]
	if ds == nil {
		ds = &DailyStat{}
		s.daily[today] = ds
	}
	ds.PV++

	if _, seen := s.allVisitors[visitorHash]; !seen {
		s.totalUV++
		if len(s.allVisitors) < maxTrackedUV {
			s.allVisitors[visitorHash] = struct{}{}
		}
	}
	if _, seenToday := s.todayVisitors[visitorHash]; !seenToday {
		ds.UV++
		if len(s.todayVisitors) < maxTrackedUV {
			s.todayVisitors[visitorHash] = struct{}{}
		}
	}

	if cleanUID != "" {
		s.memoViews[cleanUID]++
	}

	s.pruneDailyBucketsLocked()
	s.dirty = true
	s.scheduleFlushLocked()
	return s.summaryLocked(today)
}

func (s *Service) handleSummary(w http.ResponseWriter, _ *http.Request) error {
	w.Header().Set("Cache-Control", "no-store")
	return httphandler.JSON(w, http.StatusOK, s.Summary())
}

func (s *Service) handleVisit(w http.ResponseWriter, r *http.Request) error {
	if r.Method == http.MethodOptions {
		w.Header().Set("Allow", "OPTIONS, POST")
		w.WriteHeader(http.StatusNoContent)
		return nil
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", "OPTIONS, POST")
		return &httphandler.Error{Code: http.StatusMethodNotAllowed, Message: http.StatusText(http.StatusMethodNotAllowed)}
	}
	w.Header().Set("Cache-Control", "no-store")

	var req visitRequest
	if r.Body != nil {
		limited := http.MaxBytesReader(w, r.Body, maxVisitBodyBytes)
		defer limited.Close()
		dec := json.NewDecoder(limited)
		if err := dec.Decode(&req); err != nil && err.Error() != "EOF" {
			return &httphandler.Error{Code: http.StatusBadRequest, Message: "invalid visit payload"}
		}
	}

	ip := clientip.FromContext(r.Context())
	if ip == "" {
		ip = r.RemoteAddr
	}
	summary := s.RecordVisit(r.Context(), ip, r.UserAgent(), req.Path, req.MemoUID)
	return httphandler.JSON(w, http.StatusOK, summary)
}

func (s *Service) isKnownOrExistingMemo(ctx context.Context, uid string) bool {
	s.mu.RLock()
	_, known := s.memoViews[uid]
	s.mu.RUnlock()
	if known {
		return true
	}
	if s.store == nil {
		return true
	}
	memo, err := s.store.GetMemo(ctx, &store.FindMemo{UID: &uid})
	return err == nil && memo != nil
}

func (s *Service) hashVisitor(ip, userAgent string) string {
	h := sha256.New()
	h.Write([]byte(s.secret))
	h.Write([]byte("|"))
	h.Write([]byte(strings.TrimSpace(ip)))
	h.Write([]byte("|"))
	h.Write([]byte(strings.ToLower(strings.TrimSpace(userAgent))))
	return hex.EncodeToString(h.Sum(nil))[:16]
}

func (s *Service) todayKey(t time.Time) string {
	return t.Local().Format("2006-01-02")
}

func (s *Service) pruneRecentHitsLocked(now time.Time) {
	if len(s.recentHits) < maxRecentHits {
		return
	}
	for k, ts := range s.recentHits {
		if now.Sub(ts) >= visitCooldown {
			delete(s.recentHits, k)
		}
	}
	if len(s.recentHits) >= maxRecentHits {
		s.recentHits = make(map[string]time.Time)
	}
}

func (s *Service) pruneDailyBucketsLocked() {
	if len(s.daily) <= maxDailyBuckets {
		return
	}
	keys := make([]string, 0, len(s.daily))
	for k := range s.daily {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	excess := len(keys) - maxDailyBuckets
	for i := range excess {
		delete(s.daily, keys[i])
	}
}

func (s *Service) scheduleFlushLocked() {
	if s.filePath == "" || s.flushTimer != nil {
		return
	}
	s.flushTimer = time.AfterFunc(flushInterval, func() {
		s.mu.Lock()
		s.flushTimer = nil
		s.mu.Unlock()
		if err := s.Flush(); err != nil {
			slog.Warn("failed to persist blog analytics", slog.String("error", err.Error()))
		}
	})
}

// Flush writes the current analytics snapshot atomically to disk.
func (s *Service) Flush() error {
	if s.filePath == "" {
		return nil
	}
	s.mu.Lock()
	if !s.dirty {
		s.mu.Unlock()
		return nil
	}
	state := persistedState{
		TotalPV:       s.totalPV,
		TotalUV:       s.totalUV,
		Daily:         make(map[string]*DailyStat, len(s.daily)),
		MemoViews:     make(map[string]int64, len(s.memoViews)),
		AllVisitors:   make([]string, 0, len(s.allVisitors)),
		TodayDate:     s.todayDate,
		TodayVisitors: make([]string, 0, len(s.todayVisitors)),
	}
	for k, v := range s.daily {
		if v != nil {
			cp := *v
			state.Daily[k] = &cp
		}
	}
	for k, v := range s.memoViews {
		state.MemoViews[k] = v
	}
	for k := range s.allVisitors {
		state.AllVisitors = append(state.AllVisitors, k)
	}
	for k := range s.todayVisitors {
		state.TodayVisitors = append(state.TodayVisitors, k)
	}
	s.dirty = false
	s.mu.Unlock()

	raw, err := json.Marshal(state)
	if err != nil {
		s.markDirty()
		return errors.Wrap(err, "marshal analytics state")
	}
	dir := filepath.Dir(s.filePath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		s.markDirty()
		return errors.Wrap(err, "ensure analytics directory")
	}
	tmpPath := s.filePath + ".tmp"
	if err := os.WriteFile(tmpPath, raw, 0o600); err != nil {
		s.markDirty()
		return errors.Wrap(err, "write temp analytics file")
	}
	if err := os.Rename(tmpPath, s.filePath); err != nil {
		_ = os.Remove(tmpPath)
		s.markDirty()
		return errors.Wrap(err, "replace analytics file")
	}
	return nil
}

func (s *Service) markDirty() {
	s.mu.Lock()
	s.dirty = true
	s.mu.Unlock()
}

func (s *Service) loadFromDisk() {
	if s.filePath == "" {
		return
	}
	raw, err := os.ReadFile(s.filePath)
	if err != nil {
		if !os.IsNotExist(err) {
			slog.Warn("failed to read blog analytics file", slog.String("error", err.Error()))
		}
		return
	}
	var state persistedState
	if err := json.Unmarshal(raw, &state); err != nil {
		slog.Warn("failed to parse blog analytics file", slog.String("error", err.Error()))
		return
	}
	s.totalPV = state.TotalPV
	s.totalUV = state.TotalUV
	for k, v := range state.Daily {
		if v != nil {
			cp := *v
			s.daily[k] = &cp
		}
	}
	for k, v := range state.MemoViews {
		if isValidMemoUID(k) && v > 0 {
			s.memoViews[k] = v
		}
	}
	for _, h := range state.AllVisitors {
		if h != "" {
			s.allVisitors[h] = struct{}{}
		}
	}
	today := s.todayKey(s.nowFn())
	if state.TodayDate == today {
		s.todayDate = today
		for _, h := range state.TodayVisitors {
			if h != "" {
				s.todayVisitors[h] = struct{}{}
			}
		}
	}
}

func isBotUserAgent(ua string) bool {
	lower := strings.ToLower(strings.TrimSpace(ua))
	if lower == "" {
		return false
	}
	for _, token := range botUserAgentTokens {
		if strings.Contains(lower, token) {
			return true
		}
	}
	return false
}

func isValidMemoUID(uid string) bool {
	if len(uid) == 0 || len(uid) > 64 {
		return false
	}
	for _, ch := range uid {
		if (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_' {
			continue
		}
		return false
	}
	return true
}

func normalizeVisitPath(raw string) string {
	p := strings.TrimSpace(raw)
	if p == "" {
		return "/"
	}
	if idx := strings.IndexByte(p, '?'); idx >= 0 {
		p = p[:idx]
	}
	if idx := strings.IndexByte(p, '#'); idx >= 0 {
		p = p[:idx]
	}
	if len(p) > 256 {
		p = p[:256]
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return p
}
