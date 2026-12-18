import { create } from "@bufbuild/protobuf";
import { Button, Checkbox, Input, Select, Textarea } from "@usememos/ui";
import { isEqual } from "lodash-es";
import { ArrowDownIcon, ArrowUpIcon, ImagePlusIcon, Link2Icon, MusicIcon, PlusIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { OpeningEffectCanvas, type OpeningEffectStyleKey } from "@/components/OpeningEffect";
import { useInstance } from "@/contexts/InstanceContext";
import { isFieldManaged, useManagedResource } from "@/hooks/useConfigurationQueries";
import { uploadWithSpec } from "@/lib/attachment-upload";
import { handleError } from "@/lib/error";
import { showErrorToast, toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { AttachmentSchema, UploadAttachmentSpecSchema } from "@/types/proto/api/attachment_service_pb";
import {
  type InstanceSetting_GeneralSetting,
  InstanceSetting_GeneralSetting_BgmPlayMode,
  type InstanceSetting_GeneralSetting_BgmSetting,
  InstanceSetting_GeneralSetting_BgmSettingSchema,
  type InstanceSetting_GeneralSetting_BgmTrack,
  InstanceSetting_GeneralSetting_BgmTrackSchema,
  InstanceSetting_GeneralSetting_OpeningEffectMode,
  type InstanceSetting_GeneralSetting_OpeningEffectSetting,
  InstanceSetting_GeneralSetting_OpeningEffectSettingSchema,
  InstanceSetting_GeneralSetting_OpeningEffectStyle,
  InstanceSetting_GeneralSettingSchema,
  InstanceSetting_Key,
  InstanceSettingSchema,
} from "@/types/proto/api/instance_service_pb";
import { useTranslate } from "@/utils/i18n";
import ManagedByConfigurationChip from "./ManagedByConfigurationChip";
import SettingGroup from "./SettingGroup";
import { SettingList, SettingListItem } from "./SettingList";
import SettingSection from "./SettingSection";
import useInstanceSettingUpdater, { buildInstanceSettingName } from "./useInstanceSettingUpdater";

function createDefaultBgm(existing?: InstanceSetting_GeneralSetting_BgmSetting): InstanceSetting_GeneralSetting_BgmSetting {
  return create(InstanceSetting_GeneralSetting_BgmSettingSchema, {
    enabled: existing?.enabled ?? false,
    autoplayOnInteraction: existing?.autoplayOnInteraction ?? true,
    defaultVolume: existing && existing.defaultVolume > 0 ? existing.defaultVolume : 0.6,
    defaultPlayMode: existing?.defaultPlayMode || InstanceSetting_GeneralSetting_BgmPlayMode.RANDOM,
    tracks: (existing?.tracks ?? []).map((track) =>
      create(InstanceSetting_GeneralSetting_BgmTrackSchema, {
        id: track.id,
        title: track.title,
        artist: track.artist,
        audioUrl: track.audioUrl,
        audioAttachmentUid: track.audioAttachmentUid,
        coverUrl: track.coverUrl,
        coverAttachmentUid: track.coverAttachmentUid,
      }),
    ),
  });
}

function createDefaultOpeningEffect(
  existing?: InstanceSetting_GeneralSetting_OpeningEffectSetting,
): InstanceSetting_GeneralSetting_OpeningEffectSetting {
  return create(InstanceSetting_GeneralSetting_OpeningEffectSettingSchema, {
    enabled: existing?.enabled ?? false,
    style: existing?.style || InstanceSetting_GeneralSetting_OpeningEffectStyle.AURORA,
    displayMode: existing?.displayMode || InstanceSetting_GeneralSetting_OpeningEffectMode.AMBIENT_HERO,
    headline: existing?.headline ?? "",
    subtitles: [...(existing?.subtitles ?? [])],
    hudLabel: existing?.hudLabel ?? "",
  });
}

function stripFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx > 0 ? filename.slice(0, idx) : filename;
}

function generateTrackId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `track-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function extractAttachmentUid(resourceName: string): string {
  return resourceName.startsWith("attachments/") ? resourceName.slice("attachments/".length) : resourceName;
}

const AmbienceSection = () => {
  const t = useTranslate();
  const saveInstanceSetting = useInstanceSettingUpdater();
  const { generalSetting: originalGeneralSetting } = useInstance();

  const [bgmSetting, setBgmSetting] = useState<InstanceSetting_GeneralSetting_BgmSetting>(() =>
    createDefaultBgm(originalGeneralSetting.bgmSetting),
  );
  const [openingEffect, setOpeningEffect] = useState<InstanceSetting_GeneralSetting_OpeningEffectSetting>(() =>
    createDefaultOpeningEffect(originalGeneralSetting.openingEffectSetting),
  );
  const [subtitlesText, setSubtitlesText] = useState(() => (originalGeneralSetting.openingEffectSetting?.subtitles ?? []).join("\n"));

  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingCoverTrackId, setUploadingCoverTrackId] = useState<string | null>(null);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [newUrlTitle, setNewUrlTitle] = useState("");
  const [newUrlArtist, setNewUrlArtist] = useState("");
  const [newAudioUrl, setNewAudioUrl] = useState("");
  const [newCoverUrl, setNewCoverUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const audioFileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const pendingCoverTrackIdRef = useRef<string | null>(null);

  const managedGeneral = useManagedResource(buildInstanceSettingName(InstanceSetting_Key.GENERAL));
  const bgmLocked = isFieldManaged(managedGeneral, "generalSetting.bgmSetting");
  const openingLocked = isFieldManaged(managedGeneral, "generalSetting.openingEffectSetting");

  useEffect(() => {
    setBgmSetting(createDefaultBgm(originalGeneralSetting.bgmSetting));
    setOpeningEffect(createDefaultOpeningEffect(originalGeneralSetting.openingEffectSetting));
    setSubtitlesText((originalGeneralSetting.openingEffectSetting?.subtitles ?? []).join("\n"));
  }, [originalGeneralSetting]);

  const styleOptions = useMemo<
    Array<{
      enumValue: InstanceSetting_GeneralSetting_OpeningEffectStyle;
      previewKey: OpeningEffectStyleKey;
      label: string;
      description: string;
    }>
  >(
    () => [
      {
        enumValue: InstanceSetting_GeneralSetting_OpeningEffectStyle.AURORA,
        previewKey: "aurora",
        label: t("setting.ambience.style-aurora"),
        description: t("setting.ambience.style-aurora-description"),
      },
      {
        enumValue: InstanceSetting_GeneralSetting_OpeningEffectStyle.CONSTELLATION,
        previewKey: "constellation",
        label: t("setting.ambience.style-constellation"),
        description: t("setting.ambience.style-constellation-description"),
      },
      {
        enumValue: InstanceSetting_GeneralSetting_OpeningEffectStyle.ZEN_INK,
        previewKey: "zen_ink",
        label: t("setting.ambience.style-zen-ink"),
        description: t("setting.ambience.style-zen-ink-description"),
      },
    ],
    [t],
  );

  const displayModeOptions = useMemo(
    () => [
      {
        value: InstanceSetting_GeneralSetting_OpeningEffectMode.AMBIENT_HERO.toString(),
        label: t("setting.ambience.mode-ambient-hero"),
      },
      {
        value: InstanceSetting_GeneralSetting_OpeningEffectMode.SPLASH_GATE.toString(),
        label: t("setting.ambience.mode-splash-gate"),
      },
    ],
    [t],
  );

  const playModeOptions = useMemo(
    () => [
      { value: InstanceSetting_GeneralSetting_BgmPlayMode.RANDOM.toString(), label: t("bgm.mode-random") },
      { value: InstanceSetting_GeneralSetting_BgmPlayMode.SEQUENCE.toString(), label: t("bgm.mode-sequence") },
      { value: InstanceSetting_GeneralSetting_BgmPlayMode.SINGLE.toString(), label: t("bgm.mode-single") },
    ],
    [t],
  );

  const normalizedOpeningEffect = useMemo(
    () =>
      create(InstanceSetting_GeneralSetting_OpeningEffectSettingSchema, {
        ...openingEffect,
        subtitles: subtitlesText
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      }),
    [openingEffect, subtitlesText],
  );

  const hasUnsavedChanges = useMemo(() => {
    const originalBgm = createDefaultBgm(originalGeneralSetting.bgmSetting);
    const originalOpening = createDefaultOpeningEffect(originalGeneralSetting.openingEffectSetting);
    return !isEqual(bgmSetting, originalBgm) || !isEqual(normalizedOpeningEffect, originalOpening);
  }, [bgmSetting, normalizedOpeningEffect, originalGeneralSetting.bgmSetting, originalGeneralSetting.openingEffectSetting]);

  const updateBgm = (partial: Partial<InstanceSetting_GeneralSetting_BgmSetting>) => {
    setBgmSetting((prev) =>
      create(InstanceSetting_GeneralSetting_BgmSettingSchema, {
        ...prev,
        ...partial,
      }),
    );
  };

  const updateOpening = (partial: Partial<InstanceSetting_GeneralSetting_OpeningEffectSetting>) => {
    setOpeningEffect((prev) =>
      create(InstanceSetting_GeneralSetting_OpeningEffectSettingSchema, {
        ...prev,
        ...partial,
      }),
    );
  };

  const handleAudioUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) {
      return;
    }
    setUploadingAudio(true);
    try {
      const addedTracks: InstanceSetting_GeneralSetting_BgmTrack[] = [];
      for (const file of files) {
        const spec = create(UploadAttachmentSpecSchema, {
          attachment: create(AttachmentSchema, {
            filename: file.name,
            type: file.type || "audio/mpeg",
          }),
          totalSize: BigInt(file.size),
        });
        const uploaded = await uploadWithSpec(spec, file);
        const uid = extractAttachmentUid(uploaded.name);
        const url = `/file/attachments/${uid}/${encodeURIComponent(uploaded.filename || file.name)}`;
        addedTracks.push(
          create(InstanceSetting_GeneralSetting_BgmTrackSchema, {
            id: generateTrackId(),
            title: stripFileExtension(file.name),
            artist: "",
            audioUrl: url,
            audioAttachmentUid: uid,
            coverUrl: "",
            coverAttachmentUid: "",
          }),
        );
      }
      updateBgm({ tracks: [...bgmSetting.tracks, ...addedTracks] });
      toast.add({ title: t("setting.ambience.upload-audio-success"), type: "success" });
    } catch (error) {
      await handleError(error, showErrorToast, { context: "Upload BGM audio" });
    } finally {
      setUploadingAudio(false);
    }
  };

  const handleCoverUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const targetTrackId = pendingCoverTrackIdRef.current;
    pendingCoverTrackIdRef.current = null;
    if (!file || !targetTrackId) {
      return;
    }
    setUploadingCoverTrackId(targetTrackId);
    try {
      const spec = create(UploadAttachmentSpecSchema, {
        attachment: create(AttachmentSchema, {
          filename: file.name,
          type: file.type || "image/jpeg",
        }),
        totalSize: BigInt(file.size),
      });
      const uploaded = await uploadWithSpec(spec, file);
      const uid = extractAttachmentUid(uploaded.name);
      const url = `/file/attachments/${uid}/${encodeURIComponent(uploaded.filename || file.name)}`;
      updateBgm({
        tracks: bgmSetting.tracks.map((track) =>
          track.id === targetTrackId
            ? create(InstanceSetting_GeneralSetting_BgmTrackSchema, {
                ...track,
                coverUrl: url,
                coverAttachmentUid: uid,
              })
            : track,
        ),
      });
    } catch (error) {
      await handleError(error, showErrorToast, { context: "Upload BGM cover" });
    } finally {
      setUploadingCoverTrackId(null);
    }
  };

  const handleAddExternalTrack = () => {
    const audioUrl = newAudioUrl.trim();
    if (!audioUrl) {
      return;
    }
    const nextTrack = create(InstanceSetting_GeneralSetting_BgmTrackSchema, {
      id: generateTrackId(),
      title: newUrlTitle.trim() || t("setting.ambience.untitled-track"),
      artist: newUrlArtist.trim(),
      audioUrl,
      audioAttachmentUid: "",
      coverUrl: newCoverUrl.trim(),
      coverAttachmentUid: "",
    });
    updateBgm({ tracks: [...bgmSetting.tracks, nextTrack] });
    setNewUrlTitle("");
    setNewUrlArtist("");
    setNewAudioUrl("");
    setNewCoverUrl("");
    setShowUrlForm(false);
  };

  const updateTrack = (trackId: string, partial: Partial<InstanceSetting_GeneralSetting_BgmTrack>) => {
    updateBgm({
      tracks: bgmSetting.tracks.map((track) =>
        track.id === trackId
          ? create(InstanceSetting_GeneralSetting_BgmTrackSchema, {
              ...track,
              ...partial,
            })
          : track,
      ),
    });
  };

  const moveTrack = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= bgmSetting.tracks.length) {
      return;
    }
    const copy = [...bgmSetting.tracks];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, moved);
    updateBgm({ tracks: copy });
  };

  const removeTrack = (trackId: string) => {
    updateBgm({ tracks: bgmSetting.tracks.filter((track) => track.id !== trackId) });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const nextGeneral: InstanceSetting_GeneralSetting = create(InstanceSetting_GeneralSettingSchema, {
        ...originalGeneralSetting,
        bgmSetting,
        openingEffectSetting: normalizedOpeningEffect,
      });
      await saveInstanceSetting({
        key: InstanceSetting_Key.GENERAL,
        setting: create(InstanceSettingSchema, {
          name: buildInstanceSettingName(InstanceSetting_Key.GENERAL),
          value: {
            case: "generalSetting",
            value: nextGeneral,
          },
        }),
        errorContext: "Update ambience and BGM settings",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingSection title={t("setting.ambience.label")}>
      <SettingGroup
        title={t("setting.ambience.opening-title")}
        description={t("setting.ambience.opening-description")}
        actions={openingLocked ? <ManagedByConfigurationChip resource={managedGeneral} /> : undefined}
      >
        <SettingList>
          <SettingListItem label={t("setting.ambience.opening-enable")} description={t("setting.ambience.opening-enable-description")}>
            <Checkbox
              disabled={openingLocked}
              checked={openingEffect.enabled}
              onCheckedChange={(checked) => updateOpening({ enabled: Boolean(checked) })}
            />
          </SettingListItem>

          <SettingListItem label={t("setting.ambience.display-mode")} description={t("setting.ambience.display-mode-description")}>
            <Select.Root
              disabled={openingLocked}
              value={(openingEffect.displayMode || InstanceSetting_GeneralSetting_OpeningEffectMode.AMBIENT_HERO).toString()}
              items={displayModeOptions}
              onValueChange={(value) => {
                updateOpening({
                  displayMode: Number(value) || InstanceSetting_GeneralSetting_OpeningEffectMode.AMBIENT_HERO,
                });
              }}
            >
              <Select.Trigger className="min-w-fit">
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {displayModeOptions.map((option) => (
                  <Select.Item key={option.value} value={option.value}>
                    {option.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </SettingListItem>
        </SettingList>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {styleOptions.map((option) => {
            const selected = (openingEffect.style || InstanceSetting_GeneralSetting_OpeningEffectStyle.AURORA) === option.enumValue;
            return (
              <button
                key={option.previewKey}
                type="button"
                disabled={openingLocked}
                onClick={() => updateOpening({ style: option.enumValue })}
                className={cn(
                  "mu-focus flex flex-col overflow-hidden rounded-mu-lg border text-start transition-colors",
                  selected ? "border-mu-primary bg-mu-selected/40" : "border-mu-line bg-mu-surface hover:bg-mu-hover/60",
                )}
              >
                <div className="h-24 w-full overflow-hidden border-b border-mu-line">
                  <OpeningEffectCanvas styleKey={option.previewKey} paused={false} />
                </div>
                <div className="flex flex-col gap-0.5 p-3">
                  <span className="mu-label text-mu-text">{option.label}</span>
                  <span className="mu-caption text-mu-text-secondary">{option.description}</span>
                </div>
              </button>
            );
          })}
        </div>

        <SettingList>
          <SettingListItem label={t("setting.ambience.headline")} description={t("setting.ambience.headline-description")}>
            <Input
              disabled={openingLocked}
              className="w-full sm:w-72"
              value={openingEffect.headline}
              placeholder={originalGeneralSetting.customProfile?.title || "Memos"}
              onChange={(event) => updateOpening({ headline: event.target.value })}
            />
          </SettingListItem>

          <SettingListItem
            orientation="vertical"
            label={t("setting.ambience.subtitles")}
            description={t("setting.ambience.subtitles-description")}
          >
            <Textarea
              disabled={openingLocked}
              rows={3}
              value={subtitlesText}
              placeholder={t("opening-effect.default-subtitle")}
              onChange={(event) => setSubtitlesText(event.target.value)}
            />
          </SettingListItem>

          <SettingListItem label={t("setting.ambience.hud-label")} description={t("setting.ambience.hud-label-description")}>
            <Input
              disabled={openingLocked}
              className="w-full sm:w-72"
              value={openingEffect.hudLabel}
              placeholder="MEMOS · NOTES · AUDIO"
              onChange={(event) => updateOpening({ hudLabel: event.target.value })}
            />
          </SettingListItem>
        </SettingList>
      </SettingGroup>

      <SettingGroup
        title={t("setting.ambience.bgm-title")}
        description={t("setting.ambience.bgm-description")}
        showSeparator
        actions={bgmLocked ? <ManagedByConfigurationChip resource={managedGeneral} /> : undefined}
      >
        <SettingList>
          <SettingListItem label={t("setting.ambience.bgm-enable")} description={t("setting.ambience.bgm-enable-description")}>
            <Checkbox
              disabled={bgmLocked}
              checked={bgmSetting.enabled}
              onCheckedChange={(checked) => updateBgm({ enabled: Boolean(checked) })}
            />
          </SettingListItem>

          <SettingListItem label={t("setting.ambience.bgm-autoplay")} description={t("setting.ambience.bgm-autoplay-description")}>
            <Checkbox
              disabled={bgmLocked}
              checked={bgmSetting.autoplayOnInteraction}
              onCheckedChange={(checked) => updateBgm({ autoplayOnInteraction: Boolean(checked) })}
            />
          </SettingListItem>

          <SettingListItem label={t("setting.ambience.bgm-default-mode")}>
            <Select.Root
              disabled={bgmLocked}
              value={(bgmSetting.defaultPlayMode || InstanceSetting_GeneralSetting_BgmPlayMode.RANDOM).toString()}
              items={playModeOptions}
              onValueChange={(value) => {
                updateBgm({
                  defaultPlayMode: Number(value) || InstanceSetting_GeneralSetting_BgmPlayMode.RANDOM,
                });
              }}
            >
              <Select.Trigger className="min-w-fit">
                <Select.Value />
              </Select.Trigger>
              <Select.Popup>
                {playModeOptions.map((option) => (
                  <Select.Item key={option.value} value={option.value}>
                    {option.label}
                  </Select.Item>
                ))}
              </Select.Popup>
            </Select.Root>
          </SettingListItem>

          <SettingListItem label={t("setting.ambience.bgm-default-volume")} description={`${Math.round(bgmSetting.defaultVolume * 100)}%`}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              disabled={bgmLocked}
              value={bgmSetting.defaultVolume}
              onChange={(event) => updateBgm({ defaultVolume: Number(event.target.value) })}
              className="bgm-range mu-focus w-40 border border-transparent"
            />
          </SettingListItem>
        </SettingList>

        <div className="flex flex-wrap items-center gap-2">
          <input ref={audioFileInputRef} type="file" accept="audio/*" multiple className="hidden" onChange={handleAudioUpload} />
          <input ref={coverFileInputRef} type="file" accept="image/*" className="hidden" onChange={handleCoverUpload} />
          <Button
            variant="neutral"
            icon={<UploadIcon />}
            disabled={bgmLocked || uploadingAudio}
            onClick={() => audioFileInputRef.current?.click()}
          >
            {t("setting.ambience.upload-audio")}
          </Button>
          <Button variant="neutral" icon={<Link2Icon />} disabled={bgmLocked} onClick={() => setShowUrlForm((prev) => !prev)}>
            {t("setting.ambience.add-external-url")}
          </Button>
        </div>

        {showUrlForm && (
          <div className="flex flex-col gap-3 rounded-mu-lg border border-mu-line bg-mu-surface p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                value={newUrlTitle}
                placeholder={t("setting.ambience.track-title-placeholder")}
                onChange={(event) => setNewUrlTitle(event.target.value)}
              />
              <Input
                value={newUrlArtist}
                placeholder={t("setting.ambience.track-artist-placeholder")}
                onChange={(event) => setNewUrlArtist(event.target.value)}
              />
            </div>
            <Input
              value={newAudioUrl}
              placeholder={t("setting.ambience.audio-url-placeholder")}
              onChange={(event) => setNewAudioUrl(event.target.value)}
            />
            <Input
              value={newCoverUrl}
              placeholder={t("setting.ambience.cover-url-placeholder")}
              onChange={(event) => setNewCoverUrl(event.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowUrlForm(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" icon={<PlusIcon />} disabled={!newAudioUrl.trim()} onClick={handleAddExternalTrack}>
                {t("common.add")}
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 rounded-mu-lg border border-mu-line bg-mu-surface p-3">
          {bgmSetting.tracks.length === 0 ? (
            <div className="flex flex-col items-center gap-1 py-6 text-center text-mu-text-secondary">
              <MusicIcon className="mu-icon" />
              <p className="mu-caption">{t("setting.ambience.empty-tracks")}</p>
            </div>
          ) : (
            bgmSetting.tracks.map((track, idx) => (
              <div
                key={track.id}
                className="flex flex-col gap-2 rounded-mu-md border border-mu-line/70 bg-mu-canvas/50 p-3 sm:flex-row sm:items-center"
              >
                <button
                  type="button"
                  disabled={bgmLocked || uploadingCoverTrackId === track.id}
                  onClick={() => {
                    pendingCoverTrackIdRef.current = track.id;
                    coverFileInputRef.current?.click();
                  }}
                  title={t("setting.ambience.upload-cover")}
                  className="mu-focus relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-mu-md border border-mu-line bg-mu-well text-mu-text-secondary hover:bg-mu-hover"
                >
                  {track.coverUrl ? (
                    <img src={track.coverUrl} alt={track.title} className="size-full object-cover" />
                  ) : (
                    <ImagePlusIcon className="mu-icon-sm" />
                  )}
                </button>

                <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    disabled={bgmLocked}
                    value={track.title}
                    placeholder={t("setting.ambience.track-title-placeholder")}
                    onChange={(event) => updateTrack(track.id, { title: event.target.value })}
                  />
                  <Input
                    disabled={bgmLocked}
                    value={track.artist}
                    placeholder={t("setting.ambience.track-artist-placeholder")}
                    onChange={(event) => updateTrack(track.id, { artist: event.target.value })}
                  />
                  <Input
                    disabled={bgmLocked}
                    className="sm:col-span-2"
                    value={track.audioUrl}
                    placeholder={t("setting.ambience.audio-url-placeholder")}
                    onChange={(event) => updateTrack(track.id, { audioUrl: event.target.value })}
                  />
                </div>

                <div className="flex shrink-0 items-center gap-1 self-end sm:self-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<ArrowUpIcon />}
                    disabled={bgmLocked || idx === 0}
                    aria-label={t("setting.ambience.move-up")}
                    onClick={() => moveTrack(idx, -1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<ArrowDownIcon />}
                    disabled={bgmLocked || idx === bgmSetting.tracks.length - 1}
                    aria-label={t("setting.ambience.move-down")}
                    onClick={() => moveTrack(idx, 1)}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2Icon className="text-mu-danger" />}
                    disabled={bgmLocked}
                    aria-label={t("common.delete")}
                    onClick={() => removeTrack(track.id)}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </SettingGroup>

      <div className="flex justify-end">
        <Button variant="primary" disabled={!hasUnsavedChanges || saving || (bgmLocked && openingLocked)} onClick={handleSave}>
          {t("common.save")}
        </Button>
      </div>
    </SettingSection>
  );
};

export default AmbienceSection;
