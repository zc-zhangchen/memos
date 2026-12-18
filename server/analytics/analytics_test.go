package analytics

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/usememos/memos/internal/clientip"
	"github.com/usememos/memos/internal/profile"
)

func TestAnalyticsRecordDedupAndPersistence(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 18, 10, 0, 0, 0, time.Local)

	svc := NewService(&profile.Profile{Data: dir}, nil, "test-secret")
	svc.nowFn = func() time.Time { return now }

	// First visitor opens home page.
	s1 := svc.RecordVisit(context.Background(), "203.0.113.10", "Mozilla/5.0 Chrome/130", "/", "")
	if s1.TotalPV != 1 || s1.TotalUV != 1 || s1.TodayPV != 1 || s1.TodayUV != 1 {
		t.Fatalf("unexpected first visit summary: %+v", s1)
	}

	// Same visitor refreshes home page within cooldown -> deduped.
	now = now.Add(2 * time.Minute)
	s2 := svc.RecordVisit(context.Background(), "203.0.113.10", "Mozilla/5.0 Chrome/130", "/", "")
	if s2.TotalPV != 1 || s2.TotalUV != 1 {
		t.Fatalf("expected cooldown dedup on same path, got %+v", s2)
	}

	// Same visitor reads a memo -> PV increments, memoViews increments, UV stays 1.
	s3 := svc.RecordVisit(context.Background(), "203.0.113.10", "Mozilla/5.0 Chrome/130", "/memos/abc123", "abc123")
	if s3.TotalPV != 2 || s3.TotalUV != 1 || s3.MemoViews["abc123"] != 1 {
		t.Fatalf("unexpected memo visit summary: %+v", s3)
	}

	// Bot request is ignored.
	sBot := svc.RecordVisit(context.Background(), "198.51.100.7", "Googlebot/2.1", "/memos/abc123", "abc123")
	if sBot.TotalPV != 2 || sBot.TotalUV != 1 || sBot.MemoViews["abc123"] != 1 {
		t.Fatalf("expected bot to be ignored, got %+v", sBot)
	}

	// Second distinct visitor reads the same memo -> PV=3, UV=2, memoViews=2.
	s4 := svc.RecordVisit(context.Background(), "198.51.100.8", "Mozilla/5.0 Safari/605", "/memos/abc123", "abc123")
	if s4.TotalPV != 3 || s4.TotalUV != 2 || s4.TodayPV != 3 || s4.TodayUV != 2 || s4.MemoViews["abc123"] != 2 {
		t.Fatalf("unexpected second visitor summary: %+v", s4)
	}

	// Flush and reload from disk to verify persistence across restarts.
	svc.Close()
	reloaded := NewService(&profile.Profile{Data: dir}, nil, "test-secret")
	reloaded.nowFn = func() time.Time { return now }
	defer reloaded.Close()

	got := reloaded.Summary()
	if got.TotalPV != 3 || got.TotalUV != 2 || got.TodayPV != 3 || got.TodayUV != 2 || got.MemoViews["abc123"] != 2 {
		t.Fatalf("reloaded summary mismatch: %+v", got)
	}
}

func TestAnalyticsHTTPRoutes(t *testing.T) {
	svc := NewService(&profile.Profile{Data: t.TempDir()}, nil, "test-secret")
	defer svc.Close()

	mux := http.NewServeMux()
	svc.RegisterRoutes(mux)

	body, _ := json.Marshal(visitRequest{Path: "/memos/post_1", MemoUID: "post_1"})
	req := httptest.NewRequest(http.MethodPost, "/analytics/visit", bytes.NewReader(body))
	req.Header.Set("User-Agent", "Mozilla/5.0 Firefox/132")
	req = req.WithContext(clientip.WithClientIP(req.Context(), "203.0.113.55"))
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("POST /analytics/visit status = %d, want 200", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control = %q, want no-store", cc)
	}

	getReq := httptest.NewRequest(http.MethodGet, "/analytics/summary", nil)
	getRec := httptest.NewRecorder()
	mux.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET /analytics/summary status = %d, want 200", getRec.Code)
	}
	var summary Summary
	if err := json.Unmarshal(getRec.Body.Bytes(), &summary); err != nil {
		t.Fatalf("unmarshal summary: %v", err)
	}
	if summary.TotalPV != 1 || summary.TotalUV != 1 || summary.MemoViews["post_1"] != 1 {
		t.Fatalf("unexpected HTTP summary: %+v", summary)
	}
}
