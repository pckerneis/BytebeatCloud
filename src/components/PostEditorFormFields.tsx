import { useState, useRef, useCallback, useEffect } from 'react';
import { ExpressionEditor, ExpressionErrorSnippet, SnippetCodeEditor } from './ExpressionEditor';
import { AutocompleteTextarea } from './AutocompleteTextarea';
import { EditorSettingsMenu } from './EditorSettingsMenu';
import { AutocompleteInput } from './AutocompleteInput';
import { CategoryField } from './CategoryField';
import { TextmodePlayer } from './TextmodePlayer';
import { TooltipHint } from './TooltipHint';
import {
  ModeOption,
  SAMPLE_RATE_PRESETS,
  MAX_SAMPLE_RATE,
  MIN_SAMPLE_RATE,
  formatMode,
  formatSampleRate,
  nextMode,
  normalizeSampleRate,
} from '../model/expression';
import { ValidationIssue } from '../utils/expression-validator';
import type { PostMetadataModel } from '../model/postEditor';
import { LICENSE_OPTIONS, type LicenseOption } from '../model/postEditor';
import {
  parseTextmodeShareLink,
  MIN_TEXTMODE_COLS,
  MAX_TEXTMODE_COLS,
  MIN_TEXTMODE_ROWS,
  MAX_TEXTMODE_ROWS,
  MIN_TEXTMODE_FPS,
  MAX_TEXTMODE_FPS,
  DEFAULT_TEXTMODE_COLS,
  DEFAULT_TEXTMODE_ROWS,
  DEFAULT_TEXTMODE_FPS,
  TEXTMODE_CODE_MAX,
} from '../model/textmode';
import {
  EXPRESSION_MAX,
  POST_DESCRIPTION_MAX,
  POST_TITLE_MAX,
  AUTO_SKIP_DURATION_PRESETS,
  MIN_AUTO_SKIP_DURATION,
  MAX_AUTO_SKIP_DURATION,
  AUTOPLAY_DEFAULT_DURATION,
  DEBOUNCE_CODE_MS,
} from '../constants';
import type { SnippetRow } from '../model/snippet';
import { searchSnippetsRanked, recordSnippetUsage } from '../services/snippetsClient';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';

interface PostEditorFormFieldsProps {
  meta: PostMetadataModel;
  onMetaChange: (next: PostMetadataModel) => void;

  expression: string;
  onExpressionChange: (value: string) => void;

  isPlaying: boolean;
  onPlayClick: () => void;

  validationIssue: ValidationIssue | null;
  lastError: string | null;

  saveStatus: 'idle' | 'saving' | 'success';
  saveError: string;

  showActions: boolean;
  isEdit: boolean;

  liveUpdateEnabled: boolean;
  onLiveUpdateChange: (enabled: boolean) => void;

  onEnterFocusMode: () => void;

  isShareAlikeFork?: boolean;
  userId?: string;
}

function findNextPresetSampleRate(sampleRate: number): number {
  const highest = SAMPLE_RATE_PRESETS[SAMPLE_RATE_PRESETS.length - 1];

  if (sampleRate >= highest) return MIN_SAMPLE_RATE;

  for (let sr of SAMPLE_RATE_PRESETS) {
    if (sr > sampleRate) {
      return sr;
    }
  }

  return highest;
}

function findNextDurationPreset(duration: number | null): number | null {
  if (duration === null) {
    return AUTO_SKIP_DURATION_PRESETS[0];
  }

  for (let d of AUTO_SKIP_DURATION_PRESETS) {
    if (d > duration) {
      return d;
    }
  }

  return null; // Back to "Auto"
}

function formatDuration(duration: number | null): string {
  if (duration === null) {
    return `Auto`;
  }
  return `${duration}s`;
}

export function PostEditorFormFields(props: Readonly<PostEditorFormFieldsProps>) {
  const {
    meta,
    onMetaChange,
    expression,
    onExpressionChange,
    isPlaying,
    onPlayClick,
    validationIssue,
    lastError,
    showActions,
    liveUpdateEnabled,
    onLiveUpdateChange,
    onEnterFocusMode,
    isShareAlikeFork,
    isEdit,
    userId,
  } = props;

  const expressionLength = new TextEncoder().encode(expression).length;
  const isExpressionTooLong = expressionLength > EXPRESSION_MAX;

  const textmodeCodeLength = new TextEncoder().encode(meta.textmodeProgram?.code ?? '').length;
  const isTextmodeCodeTooLong = textmodeCodeLength > TEXTMODE_CODE_MAX;

  const { title, description, mode, sampleRate, license, autoSkipDuration, textmodeProgram } = meta;
  const [sampleRateModalOpen, setSampleRateModalOpen] = useState(false);
  const [sampleRateInput, setSampleRateInput] = useState(sampleRate.toString());
  const [durationModalOpen, setDurationModalOpen] = useState(false);
  const [durationInput, setDurationInput] = useState(
    (autoSkipDuration ?? AUTOPLAY_DEFAULT_DURATION).toString(),
  );
  const longPressTimeoutRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const durationLongPressTimeoutRef = useRef<number | null>(null);
  const durationLongPressTriggeredRef = useRef(false);
  const currentLicense = LICENSE_OPTIONS.find((opt) => opt.value === license);
  const [snippetsModalOpen, setSnippetsModalOpen] = useState(false);
  const [snippetSearch, setSnippetSearch] = useState('');
  const [snippetResults, setSnippetResults] = useState<SnippetRow[]>([]);
  const [snippetSearchLoading, setSnippetSearchLoading] = useState(false);
  const snippetSearchTimerRef = useRef<number | null>(null);
  const [snippetPage, setSnippetPage] = useState(0);
  const [snippetHasMore, setSnippetHasMore] = useState(false);
  const [snippetLoadingMore, setSnippetLoadingMore] = useState(false);
  const snippetLoadingMoreRef = useRef(false);
  const snippetSentinelRef = useRef<HTMLDivElement | null>(null);
  const snippetSearchRef = useRef('');

  useInfiniteScroll({
    hasMore: snippetHasMore,
    loadingMoreRef: snippetLoadingMoreRef,
    sentinelRef: snippetSentinelRef,
    setPage: setSnippetPage,
  });

  const openSampleRateModal = () => {
    setSampleRateInput(sampleRate.toString());
    setSampleRateModalOpen(true);
  };

  const closeSampleRateModal = () => {
    setSampleRateModalOpen(false);
  };

  const commitSampleRateFromInput = () => {
    const parsed = parseFloat(sampleRateInput);
    if (Number.isNaN(parsed)) return;

    onMetaChange({ ...meta, sampleRate: normalizeSampleRate(parsed) });
    setSampleRateModalOpen(false);
  };

  const startSampleRateLongPress = () => {
    if (longPressTimeoutRef.current !== null) {
      window.clearTimeout(longPressTimeoutRef.current);
    }
    longPressTriggeredRef.current = false;
    longPressTimeoutRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      openSampleRateModal();
    }, 500);
  };

  const cancelSampleRateLongPress = () => {
    if (longPressTimeoutRef.current !== null) {
      window.clearTimeout(longPressTimeoutRef.current);
      longPressTimeoutRef.current = null;
    }
  };

  const toggleMode = () => {
    onMetaChange({ ...meta, mode: nextMode(mode) });
  };

  const rotateSampleRate = () => {
    onMetaChange({ ...meta, sampleRate: findNextPresetSampleRate(sampleRate) });
  };

  const openDurationModal = () => {
    setDurationInput((autoSkipDuration ?? AUTOPLAY_DEFAULT_DURATION).toString());
    setDurationModalOpen(true);
  };

  const closeDurationModal = () => {
    setDurationModalOpen(false);
  };

  const loadSnippetsPage = useCallback(
    async (query: string, page: number) => {
      if (page === 0) setSnippetSearchLoading(true);
      else setSnippetLoadingMore(true);
      const { data, hasMore } = await searchSnippetsRanked(query, userId, page);
      if (query !== snippetSearchRef.current) return; // stale response
      if (page === 0) {
        setSnippetResults(data);
      } else {
        setSnippetResults((prev) => [...prev, ...data]);
      }
      setSnippetHasMore(hasMore);
      setSnippetSearchLoading(false);
      setSnippetLoadingMore(false);
      snippetLoadingMoreRef.current = false;
    },
    [userId],
  );

  // Load next page when snippetPage changes (driven by useInfiniteScroll)
  useEffect(() => {
    if (snippetPage > 0) {
      void loadSnippetsPage(snippetSearchRef.current, snippetPage);
    }
  }, [snippetPage, loadSnippetsPage]);

  const openSnippetsModal = () => {
    setSnippetSearch('');
    snippetSearchRef.current = '';
    setSnippetResults([]);
    setSnippetPage(0);
    setSnippetHasMore(false);
    setSnippetLoadingMore(false);
    snippetLoadingMoreRef.current = false;
    setSnippetsModalOpen(true);
    void loadSnippetsPage('', 0);
  };

  const closeSnippetsModal = () => {
    setSnippetsModalOpen(false);
    if (snippetSearchTimerRef.current !== null) {
      window.clearTimeout(snippetSearchTimerRef.current);
    }
  };

  const handleSnippetSearchChange = (value: string) => {
    setSnippetSearch(value);
    snippetSearchRef.current = value;
    if (snippetSearchTimerRef.current !== null) {
      window.clearTimeout(snippetSearchTimerRef.current);
    }
    snippetSearchTimerRef.current = window.setTimeout(() => {
      setSnippetPage(0);
      setSnippetHasMore(false);
      setSnippetLoadingMore(false);
      snippetLoadingMoreRef.current = false;
      void loadSnippetsPage(value, 0);
    }, 300);
  };

  const insertSnippet = (snippetId: string, snippetCode: string) => {
    if (userId) {
      void recordSnippetUsage(snippetId, userId);
    }
    const trimmed = expression.trim();
    if (trimmed) {
      if (trimmed.endsWith(',')) {
        onExpressionChange(expression + snippetCode);
      } else {
        onExpressionChange(expression + ',' + snippetCode);
      }
    } else {
      onExpressionChange(snippetCode);
    }
    setSnippetsModalOpen(false);
  };

  const commitDurationFromInput = () => {
    const parsed = parseInt(durationInput, 10);
    if (Number.isNaN(parsed)) return;

    const clamped = Math.min(MAX_AUTO_SKIP_DURATION, Math.max(MIN_AUTO_SKIP_DURATION, parsed));
    onMetaChange({ ...meta, autoSkipDuration: clamped });
    setDurationModalOpen(false);
  };

  const startDurationLongPress = () => {
    if (durationLongPressTimeoutRef.current !== null) {
      window.clearTimeout(durationLongPressTimeoutRef.current);
    }
    durationLongPressTriggeredRef.current = false;
    durationLongPressTimeoutRef.current = window.setTimeout(() => {
      durationLongPressTriggeredRef.current = true;
      openDurationModal();
    }, 500);
  };

  const cancelDurationLongPress = () => {
    if (durationLongPressTimeoutRef.current !== null) {
      window.clearTimeout(durationLongPressTimeoutRef.current);
      durationLongPressTimeoutRef.current = null;
    }
  };

  const rotateDuration = () => {
    onMetaChange({ ...meta, autoSkipDuration: findNextDurationPreset(autoSkipDuration) });
  };

  const [textmodeShareLinkInput, setTextmodeShareLinkInput] = useState('');
  const [textmodeShareLinkError, setTextmodeShareLinkError] = useState('');
  const [textmodePreviewError, setTextmodePreviewError] = useState('');
  const [textmodePreviewProgram, setTextmodePreviewProgram] = useState(textmodeProgram);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTextmodePreviewError('');
      setTextmodePreviewProgram(textmodeProgram);
    }, DEBOUNCE_CODE_MS);
    return () => window.clearTimeout(timer);
  }, [textmodeProgram]);

  const handleAddTextmodeProgram = () => {
    onMetaChange({
      ...meta,
      textmodeProgram: {
        code: '',
        cols: DEFAULT_TEXTMODE_COLS,
        rows: DEFAULT_TEXTMODE_ROWS,
        fps: DEFAULT_TEXTMODE_FPS,
      },
    });
  };

  const handleRemoveTextmodeProgram = () => {
    onMetaChange({ ...meta, textmodeProgram: null });
    setTextmodeShareLinkInput('');
    setTextmodeShareLinkError('');
    setTextmodePreviewError('');
  };

  const handleTextmodeCodeChange = (code: string) => {
    if (!textmodeProgram) return;
    onMetaChange({ ...meta, textmodeProgram: { ...textmodeProgram, code } });
  };

  const handleTextmodeNumberChange = (
    field: 'cols' | 'rows' | 'fps',
    min: number,
    max: number,
    value: string,
  ) => {
    if (!textmodeProgram) return;
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(max, Math.max(min, parsed));
    onMetaChange({ ...meta, textmodeProgram: { ...textmodeProgram, [field]: clamped } });
  };

  const handleImportTextmodeShareLink = () => {
    const parsed = parseTextmodeShareLink(textmodeShareLinkInput);
    if (!parsed) {
      setTextmodeShareLinkError('Could not read that share link.');
      return;
    }
    setTextmodeShareLinkError('');
    setTextmodePreviewError('');
    onMetaChange({ ...meta, textmodeProgram: parsed });
  };

  const noopTogglePlay = () => {};

  return (
    <>
      <label className="field">
        <AutocompleteInput
          maxLength={POST_TITLE_MAX}
          value={title}
          onChange={(val) => onMetaChange({ ...meta, title: val })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
            }
          }}
          className="border-bottom-accent-focus post-title-input"
          placeholder="Name your bytebeat expression"
        />
      </label>

      <div className="editor-box">
        <div className="chips editor-toolbar">
          <button type="button" className="chip" onClick={toggleMode}>
            {formatMode(mode)}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              if (longPressTriggeredRef.current) {
                longPressTriggeredRef.current = false;
                return;
              }
              rotateSampleRate();
            }}
            onMouseDown={startSampleRateLongPress}
            onMouseUp={cancelSampleRateLongPress}
            onMouseLeave={cancelSampleRateLongPress}
            onTouchStart={startSampleRateLongPress}
            onTouchEnd={cancelSampleRateLongPress}
            onTouchCancel={cancelSampleRateLongPress}
          >
            {formatSampleRate(sampleRate)}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => {
              if (durationLongPressTriggeredRef.current) {
                durationLongPressTriggeredRef.current = false;
                return;
              }
              rotateDuration();
            }}
            onMouseDown={startDurationLongPress}
            onMouseUp={cancelDurationLongPress}
            onMouseLeave={cancelDurationLongPress}
            onTouchStart={startDurationLongPress}
            onTouchEnd={cancelDurationLongPress}
            onTouchCancel={cancelDurationLongPress}
          >
            {formatDuration(autoSkipDuration)}
          </button>

          <div className="editor-tools">
            <button
              type="button"
              className="editor-tool"
              onClick={openSnippetsModal}
              aria-label="+ Insert snippet"
            >
              + Snippet
            </button>
            {!textmodeProgram && (
              <button
                type="button"
                className="editor-tool"
                onClick={handleAddTextmodeProgram}
                title="Add a textmode visualizer"
              >
                + Visualizer
              </button>
            )}
            <TooltipHint
              storageKey="enter-focus-mode-fork"
              content="Distraction-free editor. Your work is preserved."
              placement="bottom"
            >
              <button
                type="button"
                className="editor-tool"
                onClick={onEnterFocusMode}
                aria-label="Enter Focus Mode"
                title="Enter focus mode (Ctrl+Shift+F)"
              >
                ⛶ Focus
              </button>
            </TooltipHint>
            <EditorSettingsMenu />
          </div>
        </div>

        {mode === ModeOption.C && (
          <div className="info-panel mode-notice">
            <div>
              C mode emulates the C language: 32-bit integers, whole divisions (<code>7/2</code> is{' '}
              <code>3</code>), casts and arrays such as <code>{'(int[]){1,2}[t>>12&1]'}</code>.
              It&#39;s still an experimental feature: expect bugs, and updates that may break posts.
            </div>
          </div>
        )}

        {mode === ModeOption.Funcbeat && (
          <div className="info-panel mode-notice">
            <div>
              In funcbeat mode, the code runs once and returns a function of the time in seconds,
              which gives samples between -1 and 1:{' '}
              <code>{'return t => sin(t * 440 * TAU) / 2'}</code>. That function also receives the
              sample rate, as a second argument.
            </div>
          </div>
        )}

        <div className="expression-input">
          <ExpressionEditor value={expression} mode={mode} onChange={onExpressionChange} />
        </div>
        <div className="field-footer">
          <button
            type="button"
            className="button primary"
            disabled={!isPlaying && (!expression.trim() || !!validationIssue)}
            onClick={onPlayClick}
            title="Play / Stop (Ctrl+Enter)"
          >
            {isPlaying ? 'Stop' : 'Play'}
          </button>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={liveUpdateEnabled}
              onChange={(e) => onLiveUpdateChange(e.target.checked)}
            />{' '}
            Live update
          </label>
          <span className={isExpressionTooLong ? 'counter error' : 'counter'}>
            {expressionLength} / {EXPRESSION_MAX}
          </span>
        </div>
      </div>

      {validationIssue && (
        <div className="expression-preview">
          {validationIssue.message}
          <ExpressionErrorSnippet expression={expression} issue={validationIssue} />
        </div>
      )}
      {lastError ? <p className="error-message">{lastError}</p> : null}

      {textmodeProgram ? (
        <details className="textmode-editor-helper" open>
          <summary>Textmode visualizer</summary>
          <div className="textmode-editor-body">
            <div className="info-panel">
              <div>
                This lets you add a{' '}
                <a href="https://textmode.cloud" target="_blank" rel="noopener noreferrer">
                  TextModeCloud
                </a>{' '}
                visualizer to your post. It&#39;s still an experimental feature — expect it to
                change, break, or be removed without notice.
              </div>
            </div>
            <div className="field-row">
              <input
                type="text"
                placeholder="Paste a textmode share link…"
                value={textmodeShareLinkInput}
                onChange={(e) => setTextmodeShareLinkInput(e.target.value)}
                className="border-bottom-accent-focus flex-grow"
              />
              <button
                type="button"
                className="button secondary small"
                onClick={handleImportTextmodeShareLink}
                disabled={!textmodeShareLinkInput.trim()}
              >
                Import
              </button>
            </div>
            {textmodeShareLinkError && (
              <p className="error-message smaller">{textmodeShareLinkError}</p>
            )}

            <SnippetCodeEditor value={textmodeProgram.code} onChange={handleTextmodeCodeChange} />
            <div className="field-footer">
              <span className={isTextmodeCodeTooLong ? 'counter error' : 'counter'}>
                {textmodeCodeLength} / {TEXTMODE_CODE_MAX}
              </span>
            </div>

            <div className="chips">
              <label className="field-inline">
                Width
                <input
                  type="number"
                  min={MIN_TEXTMODE_COLS}
                  max={MAX_TEXTMODE_COLS}
                  value={textmodeProgram.cols}
                  onChange={(e) =>
                    handleTextmodeNumberChange(
                      'cols',
                      MIN_TEXTMODE_COLS,
                      MAX_TEXTMODE_COLS,
                      e.target.value,
                    )
                  }
                />
              </label>
              <label className="field-inline">
                Height
                <input
                  type="number"
                  min={MIN_TEXTMODE_ROWS}
                  max={MAX_TEXTMODE_ROWS}
                  value={textmodeProgram.rows}
                  onChange={(e) =>
                    handleTextmodeNumberChange(
                      'rows',
                      MIN_TEXTMODE_ROWS,
                      MAX_TEXTMODE_ROWS,
                      e.target.value,
                    )
                  }
                />
              </label>
              <label className="field-inline">
                FPS
                <input
                  type="number"
                  min={MIN_TEXTMODE_FPS}
                  max={MAX_TEXTMODE_FPS}
                  value={textmodeProgram.fps}
                  onChange={(e) =>
                    handleTextmodeNumberChange(
                      'fps',
                      MIN_TEXTMODE_FPS,
                      MAX_TEXTMODE_FPS,
                      e.target.value,
                    )
                  }
                />
              </label>
            </div>

            {textmodePreviewProgram && (
              <div className="textmode-editor-preview">
                <TextmodePlayer
                  program={textmodePreviewProgram}
                  isActive={true}
                  onTogglePlay={noopTogglePlay}
                  onError={setTextmodePreviewError}
                  hideOverlay
                  height={240}
                />
              </div>
            )}
            {textmodePreviewError && (
              <p className="error-message smaller">{textmodePreviewError}</p>
            )}

            <button
              type="button"
              className="button secondary small ghost"
              onClick={handleRemoveTextmodeProgram}
            >
              Remove visualizer
            </button>
          </div>
        </details>
      ) : null}

      <div className="post-details">
        <label className="post-details-row">
          <span className="post-details-label">Description</span>
          <AutocompleteTextarea
            value={description}
            onChange={(val) => onMetaChange({ ...meta, description: val })}
            placeholder="Add an optional description. #tags and @mentions work here."
            maxLength={POST_DESCRIPTION_MAX}
            rows={3}
          />
        </label>

        {showActions && (
          <>
            <CategoryField
              value={meta.category}
              onChange={(category) => onMetaChange({ ...meta, category })}
            />

            {isShareAlikeFork || isEdit ? (
              <div className="post-details-row">
                <span className="post-details-label">License</span>
                <div>
                  <span className="license-locked-label">{currentLicense?.label}</span>
                  <p className="field-hint">
                    {isShareAlikeFork
                      ? 'This post is derived from a Share-Alike work, so the license can’t be changed.'
                      : 'Reuse permissions are locked to protect people who may already be using this work.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="post-details-row">
                <label className="post-details-label" htmlFor="post-license">
                  License
                </label>
                <div>
                  <select
                    id="post-license"
                    value={license}
                    onChange={(e) =>
                      onMetaChange({ ...meta, license: e.target.value as LicenseOption })
                    }
                  >
                    {LICENSE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="field-hint">{currentLicense?.description}</p>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {sampleRateModalOpen && (
        <div className="modal-backdrop">
          <div
            className="modal"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                commitSampleRateFromInput();
              } else if (e.key === 'Escape') {
                closeSampleRateModal();
              }
            }}
          >
            <h2>Sample rate</h2>
            <p>
              Enter a value between {MIN_SAMPLE_RATE} and {MAX_SAMPLE_RATE}. Decimals are rounded to
              the nearest thousandth.
            </p>
            <input
              type="number"
              min={MIN_SAMPLE_RATE}
              max={MAX_SAMPLE_RATE}
              value={sampleRateInput}
              step="any"
              onChange={(e) => setSampleRateInput(e.target.value)}
              className="w-full mb-12"
            />
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={closeSampleRateModal}>
                Cancel
              </button>
              <button
                type="button"
                className="button primary"
                onClick={commitSampleRateFromInput}
                disabled={Number.isNaN(parseFloat(sampleRateInput))}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {durationModalOpen && (
        <div className="modal-backdrop">
          <div
            className="modal"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                commitDurationFromInput();
              } else if (e.key === 'Escape') {
                closeDurationModal();
              }
            }}
          >
            <h2>Auto-skip duration</h2>
            <p>
              Enter a value in seconds ({MIN_AUTO_SKIP_DURATION} - {MAX_AUTO_SKIP_DURATION}).
            </p>
            <input
              type="number"
              min={MIN_AUTO_SKIP_DURATION}
              max={MAX_AUTO_SKIP_DURATION}
              value={durationInput}
              onChange={(e) => setDurationInput(e.target.value.replace(/[^0-9]/g, ''))}
              className="w-full mb-12"
            />
            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={closeDurationModal}>
                Cancel
              </button>
              <button
                type="button"
                className="button primary"
                onClick={commitDurationFromInput}
                disabled={Number.isNaN(parseInt(durationInput, 10))}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {snippetsModalOpen && (
        <div className="modal-backdrop">
          <div
            className="modal"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                closeSnippetsModal();
              }
            }}
          >
            <h2>Insert snippet</h2>
            <input
              type="search"
              placeholder="Search for a snippet..."
              className="border-bottom-accent-focus w-full mb-12"
              value={snippetSearch}
              onChange={(e) => handleSnippetSearchChange(e.target.value)}
            />

            <div className="snippet-results-list">
              {snippetSearchLoading && snippetResults.length === 0 && (
                <p className="secondary-text">Searching…</p>
              )}
              {!snippetSearchLoading && snippetResults.length === 0 && (
                <p className="secondary-text">No snippets found.</p>
              )}
              {snippetResults.map((s) => (
                <div
                  key={s.id}
                  className="snippet-result-item"
                  onClick={() => insertSnippet(s.id, s.snippet)}
                >
                  <div>
                    <strong>{s.name}</strong>
                    {s.username && <span className="secondary-text"> by @{s.username}</span>}
                  </div>
                  <code className="secondary-text">{s.snippet}</code>
                  {s.description && <div className="secondary-text smaller">{s.description}</div>}
                </div>
              ))}
              {snippetHasMore && (
                <div
                  ref={snippetSentinelRef}
                  style={{ height: 1 }}
                  data-testid="snippet-scroll-sentinel"
                />
              )}
              {snippetLoadingMore && <p className="secondary-text">Loading more…</p>}
            </div>

            <div className="modal-actions">
              <button type="button" className="button secondary" onClick={closeSnippetsModal}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
