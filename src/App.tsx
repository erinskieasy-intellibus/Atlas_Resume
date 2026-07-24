import {
  AlertCircle,
  Activity,
  BriefcaseBusiness,
  Check,
  CheckCircle2,
  Circle,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Command,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Grid2X2,
  Layers3,
  List,
  ListFilter,
  LogIn,
  LogOut,
  Loader2,
  type LucideIcon,
  MoreHorizontal,
  PanelLeft,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  UploadCloud,
  UserRound,
  UserRoundPlus,
  UsersRound,
  X
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BulkImportPanel } from "./BulkImportPanel";
import { BulkCliGuide } from "./BulkCliGuide";
import { BulkPipelineControls } from "./BulkPipelineControls";
import { BulkPipelineDashboard } from "./BulkPipelineDashboard";
import { AppFooter } from "./AppFooter";
import { ContentManager } from "./ContentManager";
import { ContentWorkspace } from "./ContentWorkspace";
import {
  SENIORITY_OPTIONS,
  type CandidateExperience,
  type CandidateProfile,
  type CandidateSkill,
  type StoredCandidate,
  emptyCandidateProfile,
  joinListInput,
  normalizeCandidateProfile,
  splitListInput
} from "../shared/candidate";
import {
  DEFAULT_FIELD_CONFIG,
  isFieldEnabled,
  mergeFieldConfig,
  type ResumeFieldConfig
} from "../shared/fieldConfig";
import {
  JOB_EMPLOYMENT_TYPES,
  JOB_POSTING_STATUSES,
  JOB_WORK_ARRANGEMENTS,
  emptyJobPostingInput,
  type JobEmploymentType,
  type JobPosting,
  type JobPostingInput,
  type JobPostingStatus,
  type JobWorkArrangement
} from "../shared/jobPosting";
import {
  isFooterContentView,
  type FooterContentView
} from "../shared/contentPage";
import { MarkdownContent } from "./MarkdownContent";
import { MarkdownEditor } from "./MarkdownEditor";
import { SystemWorkspace } from "./SystemWorkspace";
import {
  ApiError,
  type AuthUser,
  type BigParserColumnDictionaryEntry,
  type BigParserTestInput,
  type BigParserTestResponse,
  type BigParserTestRow,
  type LoginAccountHint,
  type SystemView,
  claimBigParserBlankColumn,
  clearLoginHint,
  exchangeGoogleCredential,
  extractResume,
  fetchBigParserTest,
  fetchCaptchaConfig,
  fetchFieldConfig,
  fetchCurrentUser,
  fetchGoogleCredentialConfig,
  fetchIntakeContext,
  fetchIntakeVerification,
  fetchJobPostings,
  fetchLoginHint,
  fetchResumeUrl,
  insertBigParserTestRow,
  logoutCurrentUser,
  renameBigParserColumn,
  saveCandidate,
  saveJobPosting,
  searchCandidates,
  setupBigParserTestColumns,
  updateFieldConfig,
  verifyIntakeAccess
} from "./lib/api";

type AppTab = "intake" | "review" | "search" | "system" | "admin" | "content";
type AdminView = "setup" | "pipeline" | "workers" | "cli" | "bulk" | "bigparser" | "content";
type AsyncStatus = "idle" | "working" | "done" | "error";
type AuthStatus = "loading" | "anonymous" | "authenticated";
type LoginIntent = "continue" | "another" | "create";
type ActivityStatus = Exclude<AsyncStatus, "idle">;

interface ActivityEvent {
  id: number;
  action: string;
  status: ActivityStatus;
  message: string;
  detail?: string;
  phase?: string;
  statusCode?: number;
  timestamp: string;
}

interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  run: () => void;
}

interface TurnstileRenderOptions {
  sitekey: string;
  theme?: "auto" | "light" | "dark";
  size?: "normal" | "compact" | "flexible";
  action?: string;
  callback?: (token: string) => void;
  "error-callback"?: (code: string) => void;
  "expired-callback"?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

interface GoogleIdentityCredentialResponse {
  credential?: string;
}

interface GoogleIdentityInitializeOptions {
  client_id: string;
  callback: (response: GoogleIdentityCredentialResponse) => void;
  nonce: string;
  use_fedcm_for_prompt: boolean;
  context: "signin";
  auto_select: boolean;
}

interface GoogleIdentityApi {
  initialize: (options: GoogleIdentityInitializeOptions) => void;
  prompt: () => void;
  cancel: () => void;
}

interface GoogleIdentityServices {
  accounts: {
    id: GoogleIdentityApi;
  };
}

interface AlignedFloatingApi {
  place: (trigger: HTMLElement, panel: HTMLElement, options?: { root?: HTMLElement }) => void;
  reset: (panel: HTMLElement, root?: HTMLElement) => void;
}

interface AlignedScrollbarApi {
  init: (root?: ParentNode) => void;
  update: (scroller: HTMLElement) => void;
}

interface AlignedUploadApi {
  reset: () => void;
  selectFile: (file: File) => void;
  setProgress: (value: number) => void;
  setState: (state: "idle" | "selected" | "uploading" | "success") => void;
  setSuccess: (message?: string) => void;
  setUploading: () => void;
}

interface AlignedUploadRoot extends HTMLElement {
  dsUpload?: AlignedUploadApi;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    google?: GoogleIdentityServices;
    AlignedFloating?: AlignedFloatingApi;
    AlignedScrollbar?: AlignedScrollbarApi;
    AlignedUpload?: {
      create: (root: AlignedUploadRoot) => AlignedUploadApi | null;
      init: (root?: ParentNode) => void;
    };
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;
let googleIdentityScriptPromise: Promise<GoogleIdentityServices> | null = null;

const loadTurnstile = (): Promise<TurnstileApi> => {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById("atlas-turnstile-script") as HTMLScriptElement | null;
    const script = existing ?? document.createElement("script");

    script.id = "atlas-turnstile-script";
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        reject(new Error("Turnstile loaded without exposing the widget API."));
      }
    };
    script.onerror = () => reject(new Error("Turnstile script failed to load."));

    if (!existing) {
      document.head.append(script);
    }
  });

  return turnstileScriptPromise;
};

const loadGoogleIdentityServices = (): Promise<GoogleIdentityServices> => {
  if (window.google) return Promise.resolve(window.google);
  if (googleIdentityScriptPromise) return googleIdentityScriptPromise;

  googleIdentityScriptPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById("atlas-google-identity-script") as HTMLScriptElement | null;
    const script = existing ?? document.createElement("script");

    script.id = "atlas-google-identity-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google) {
        resolve(window.google);
      } else {
        reject(new Error("Google Identity Services loaded without exposing its browser API."));
      }
    };
    script.onerror = () => reject(new Error("Google Identity Services failed to load."));

    if (!existing) {
      document.head.append(script);
    }
  });

  return googleIdentityScriptPromise;
};

const toLoginAccountHint = (user: AuthUser): LoginAccountHint => ({
  email: user.email,
  fullName: user.fullName,
  avatarUrl: user.avatarUrl
});

const currencyFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0
});

const formatBytes = (bytes: number) => {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${currencyFormatter.format(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatJobDate = (value: string) =>
  new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));

const acceptedResumeTypes = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/markdown"
];

const acceptedResumeExtensions = [".pdf", ".docx", ".txt", ".md"];

const isAllowedResumeFile = (file: File) => {
  const lowerName = file.name.toLowerCase();
  return (
    acceptedResumeTypes.includes(file.type) ||
    file.type.startsWith("text/") ||
    acceptedResumeExtensions.some((extension) => lowerName.endsWith(extension))
  );
};

const tabLabels: Record<AppTab, string> = {
  intake: "Jobs",
  review: "Candidate Review",
  search: "Semantic Search",
  system: "System",
  admin: "Admin Console",
  content: "Help & Policies"
};

const emptyBigParserForm: BigParserTestInput = {
  name: "",
  email: "",
  role: "",
  notes: "",
  source: "Atlas admin test"
};

const emptyBigParserColumnForm = {
  name: "",
  description: ""
};

const getBigParserColumnKey = (column: Pick<BigParserColumnDictionaryEntry, "columnId" | "position">) =>
  `${column.columnId}:${column.position}`;

const formatBigParserColumnOption = (column: BigParserColumnDictionaryEntry) =>
  `Column ${column.position + 1}: ${column.name}`;

const formatEndpoint = (endpoint: string) => {
  try {
    return new URL(endpoint).pathname;
  } catch {
    return endpoint;
  }
};

const formatPhase = (phase?: string) => (phase ? phase.replace(/_/g, " ") : undefined);
const formatJobOption = (value: string | null) =>
  value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : "Not specified";
const summarizeMarkdown = (value: string) =>
  value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^[#>*+-]+\s+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const getErrorActivity = (error: unknown, fallback: string) => {
  if (error instanceof ApiError) {
    const phase = formatPhase(error.phase);
    const endpoint = formatEndpoint(error.endpoint);
    const detail = [`HTTP ${error.status}`, endpoint, phase].filter(Boolean).join(" / ");

    return {
      message: error.message || fallback,
      detail,
      phase: error.phase,
      statusCode: error.status
    };
  }

  if (error instanceof Error) {
    return {
      message: error.message || fallback
    };
  }

  return {
    message: fallback
  };
};

const updateProfile = <K extends keyof CandidateProfile>(
  profile: CandidateProfile,
  key: K,
  value: CandidateProfile[K]
): CandidateProfile => ({
  ...profile,
  [key]: value
});

const TextField = ({
  label,
  value,
  onChange,
  placeholder,
  type = "text"
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) => (
  <label className="field ds-field">
    <span className="ds-field__label">{label}</span>
    <input
      className="ds-field__control"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      type={type}
    />
  </label>
);

const TextAreaField = ({
  label,
  value,
  onChange,
  placeholder
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) => (
  <label className="field field-full ds-field ds-field--full">
    <span className="ds-field__label">{label}</span>
    <textarea
      className="ds-field__control"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      rows={5}
    />
  </label>
);

const ListField = ({
  label,
  value,
  onChange,
  placeholder
}: {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
}) => (
  <label className="field ds-field">
    <span className="ds-field__label">{label}</span>
    <input
      className="ds-field__control"
      value={joinListInput(value)}
      onChange={(event) => onChange(splitListInput(event.target.value))}
      placeholder={placeholder}
    />
  </label>
);

interface SelectMenuOption {
  value: string;
  label: string;
}

const SelectMenu = ({
  id,
  value,
  options,
  onChange,
  className = "",
  triggerClassName = "",
  triggerContent,
  ariaLabel
}: {
  id: string;
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  className?: string;
  triggerClassName?: string;
  triggerContent?: ReactNode;
  ariaLabel?: string;
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;

    const placeMenu = () => {
      if (!triggerRef.current || !popoverRef.current || !rootRef.current) return;
      window.AlignedFloating?.place(triggerRef.current, popoverRef.current, { root: rootRef.current });
      window.AlignedScrollbar?.init(rootRef.current);
      window.AlignedScrollbar?.update(popoverRef.current);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    const frame = window.requestAnimationFrame(placeMenu);

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", placeMenu);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", placeMenu);
      if (popoverRef.current && rootRef.current) {
        window.AlignedFloating?.reset(popoverRef.current, rootRef.current);
      }
    };
  }, [open]);

  return (
    <div className={`ds-select-menu ${className} ${open ? "is-open" : ""}`} data-ds-select-menu ref={rootRef}>
      <button
        className={`ds-select-trigger ${triggerClassName}`}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        ref={triggerRef}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {triggerContent ?? (
          <>
            <span className="ds-select-value">{selected?.label ?? "Select"}</span>
            <i className="ds-select-chevron" aria-hidden="true"></i>
          </>
        )}
      </button>
      <div
        className={`ds-select-popover ${open ? "is-open" : ""}`}
        id={id}
        role="listbox"
        hidden={!open}
        ref={popoverRef}
        data-ds-scrollbar
      >
        <div className="ds-select-options" data-ds-scrollbar-viewport>
          {options.map((option) => (
            <button
              className="ds-select-option"
              type="button"
              role="option"
              aria-selected={option.value === value}
              key={option.value || "all"}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
        <span className="ds-scrollbar__track" aria-hidden="true">
          <span className="ds-scrollbar__thumb"></span>
        </span>
      </div>
    </div>
  );
};

const JobFiltersMenu = ({
  workArrangement,
  employmentType,
  onWorkArrangementChange,
  onEmploymentTypeChange
}: {
  workArrangement: JobWorkArrangement | "";
  employmentType: JobEmploymentType | "";
  onWorkArrangementChange: (value: JobWorkArrangement | "") => void;
  onEmploymentTypeChange: (value: JobEmploymentType | "") => void;
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const activeCount = Number(Boolean(workArrangement)) + Number(Boolean(employmentType));
  const label = activeCount
    ? [workArrangement && formatJobOption(workArrangement), employmentType && formatJobOption(employmentType)]
        .filter(Boolean)
        .join(" · ")
    : "All jobs";

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className={`job-filters-menu ${open ? "is-open" : ""}`} ref={rootRef}>
      <button
        className="job-filters-trigger ds-top-action"
        type="button"
        aria-label={`Filter jobs: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <SlidersHorizontal size={16} />
        <span>{label}</span>
        {activeCount > 0 && <em className="ds-pill">{activeCount}</em>}
      </button>
      {open && (
        <div className="job-filters-popover" role="dialog" aria-label="Job filters">
          <label className="ds-field">
            <span className="ds-field__label">Work arrangement</span>
            <select
              className="ds-field__control"
              value={workArrangement}
              onChange={(event) => onWorkArrangementChange(event.target.value as JobWorkArrangement | "")}
            >
              <option value="">Any arrangement</option>
              {JOB_WORK_ARRANGEMENTS.map((value) => <option key={value} value={value}>{formatJobOption(value)}</option>)}
            </select>
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Employment type</span>
            <select
              className="ds-field__control"
              value={employmentType}
              onChange={(event) => onEmploymentTypeChange(event.target.value as JobEmploymentType | "")}
            >
              <option value="">Any employment type</option>
              {JOB_EMPLOYMENT_TYPES.map((value) => <option key={value} value={value}>{formatJobOption(value)}</option>)}
            </select>
          </label>
          {activeCount > 0 && (
            <button className="ds-button" type="button" onClick={() => {
              onWorkArrangementChange("");
              onEmploymentTypeChange("");
            }}>
              Clear filters
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const EmptyState = ({ title, body }: { title: string; body: string }) => (
  <div className="empty-state ds-empty-state">
    <FileText size={20} />
    <strong>{title}</strong>
    <span>{body}</span>
  </div>
);

const ActivityIcon = ({ status }: { status: ActivityStatus }) => {
  if (status === "working") return <Loader2 className="spin" size={16} />;
  if (status === "done") return <CheckCircle2 size={16} />;
  return <AlertCircle size={16} />;
};

const InlineLoader = ({ label, detail }: { label: string; detail: string }) => (
  <div className="inline-loader ds-notice ds-notice--working" role="status">
    <Loader2 className="spin" size={16} />
    <div>
      <strong>{label}</strong>
      <span>{detail}</span>
    </div>
  </div>
);

const CaptchaWidget = ({
  siteKey,
  resetSignal,
  onTokenChange,
  onError
}: {
  siteKey: string;
  resetSignal: number;
  onTokenChange: (token: string) => void;
  onError: (message: string) => void;
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onTokenChange, onError });

  useEffect(() => {
    callbacksRef.current = { onTokenChange, onError };
  }, [onTokenChange, onError]);

  useEffect(() => {
    let cancelled = false;

    const renderWidget = async () => {
      if (!containerRef.current) return;

      try {
        const turnstile = await loadTurnstile();
        if (cancelled || !containerRef.current) return;

        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "auto",
          size: "flexible",
          action: "resume-intake",
          callback: (token) => callbacksRef.current.onTokenChange(token),
          "expired-callback": () => callbacksRef.current.onTokenChange(""),
          "error-callback": (code) => {
            callbacksRef.current.onTokenChange("");
            callbacksRef.current.onError(`Verification challenge failed: ${code}`);
          }
        });
      } catch (error) {
        callbacksRef.current.onTokenChange("");
        callbacksRef.current.onError(error instanceof Error ? error.message : "Verification challenge failed to load.");
      }
    };

    void renderWidget();

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  useEffect(() => {
    if (widgetIdRef.current && window.turnstile) {
      window.turnstile.reset(widgetIdRef.current);
      callbacksRef.current.onTokenChange("");
    }
  }, [resetSignal]);

  return <div ref={containerRef} className="turnstile-container" />;
};

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#34A853"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#FBBC05"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

const LoginBrandRow = () => (
  <div className="ds-login__brand-row atlas-login__brand-row" aria-hidden="true">
    <div className="ds-login__provider-icon ds-login__provider-icon--google atlas-login__provider-icon">
      <GoogleLogo />
    </div>
    <div className="ds-login__connector">
      <span></span>
      <span></span>
      <span></span>
    </div>
    <div className="ds-login__provider-icon atlas-login__provider-icon atlas-login__site-mark">
      <Layers3 className="ds-site-icon ds-site-icon--auth" aria-hidden="true" />
    </div>
  </div>
);

const IntakeVerificationPage = ({
  job,
  captchaSiteKey,
  captchaStatus,
  verificationStatus,
  resetSignal,
  onToken,
  onError
}: {
  job: JobPosting;
  captchaSiteKey: string;
  captchaStatus: AsyncStatus;
  verificationStatus: AsyncStatus;
  resetSignal: number;
  onToken: (token: string) => void;
  onError: (message: string) => void;
}) => (
  <main className="auth-page ds-login-page">
    <section className="ds-login atlas-login atlas-intake-verification" aria-labelledby="intake-verification-title">
      <LoginBrandRow />
      <h1 className="ds-login__title" id="intake-verification-title">
        Verify your application
      </h1>
      <p className="ds-login__copy">Complete the secure check to continue to {job.title}.</p>

      {captchaStatus === "working" || verificationStatus === "working" ? (
        <InlineLoader
          label={verificationStatus === "working" ? "Verifying access" : "Loading verification"}
          detail="Preparing the approved application link."
        />
      ) : captchaStatus === "error" || !captchaSiteKey ? (
        <div className="captcha-box captcha-error ds-notice ds-notice--danger" role="alert">
          <ShieldCheck size={16} />
          <span>Applicant verification is unavailable. Please refresh and try again.</span>
        </div>
      ) : (
        <div className="captcha-box intake-captcha-box ds-detail-card">
          <div>
            <strong>Applicant verification</strong>
            <span>The resume workflow unlocks after this check.</span>
          </div>
          <CaptchaWidget
            siteKey={captchaSiteKey}
            resetSignal={resetSignal}
            onTokenChange={(token) => {
              if (token) onToken(token);
            }}
            onError={onError}
          />
        </div>
      )}

      {verificationStatus === "error" && (
        <div className="captcha-box captcha-error ds-notice ds-notice--danger" role="alert">
          <AlertCircle size={16} />
          <span>Verification did not complete. Please try the challenge again.</span>
        </div>
      )}
    </section>
  </main>
);

const AuthPage = ({
  title,
  body,
  authStatus,
  accountHint,
  googleSignInStatus,
  onContinue,
  onAnotherAccount,
  onCreateAccount,
  onClearAccount,
  onBack
}: {
  title: string;
  body: string;
  authStatus: AuthStatus;
  accountHint: LoginAccountHint | null;
  googleSignInStatus: AsyncStatus;
  onContinue: () => void;
  onAnotherAccount: () => void;
  onCreateAccount: () => void;
  onClearAccount: () => void;
  onBack?: () => void;
}) => {
  const isSigningIn = authStatus === "loading" || googleSignInStatus === "working";

  return (
    <main className="auth-page ds-login-page">
      <section className="ds-login atlas-login" aria-labelledby="auth-title">
        <LoginBrandRow />
        <h1 className="ds-login__title" id="auth-title">
          {title}
        </h1>
        <p className="ds-login__copy">{body}</p>

        {accountHint && (
          <>
            <div className="ds-login__account-wrap">
              <button
                className="ds-login__account"
                type="button"
                onClick={onContinue}
                disabled={isSigningIn}
              >
                {accountHint.avatarUrl ? (
                  <img className="ds-login__avatar" src={accountHint.avatarUrl} alt="" />
                ) : (
                  <span className="ds-login__avatar" aria-hidden="true">
                    {accountHint.email.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="ds-login__account-copy">
                  <strong>{accountHint.fullName || accountHint.email}</strong>
                  <small>{accountHint.email}</small>
                </span>
              </button>
              <button
                className="ds-login__clear"
                type="button"
                aria-label={`Forget ${accountHint.email}`}
                title="Forget this account"
                onClick={onClearAccount}
                disabled={isSigningIn}
              >
                <X aria-hidden="true" />
              </button>
            </div>

            <div className="ds-login__divider" aria-hidden="true">
              <span></span>
              <strong>OR</strong>
              <span></span>
            </div>
          </>
        )}

        <div className="ds-login__actions">
          <button
            className="ds-pill-button"
            type="button"
            onClick={accountHint ? onAnotherAccount : onContinue}
            disabled={isSigningIn}
          >
            <span className="ds-pill-button__icon" aria-hidden="true">
              {isSigningIn ? <Loader2 className="spin" size={18} /> : accountHint ? <LogIn size={18} /> : <GoogleLogo />}
            </span>
            <span>
              {isSigningIn
                ? "Signing in"
                : accountHint
                  ? "Log in to another account"
                  : "Continue with Google"}
            </span>
          </button>
          <button className="ds-pill-button" type="button" onClick={onCreateAccount} disabled={isSigningIn}>
            <span className="ds-pill-button__icon" aria-hidden="true">
              <UserRoundPlus size={18} />
            </span>
            <span>Create account</span>
          </button>
          {onBack && (
            <button className="ds-pill-button" type="button" onClick={onBack} disabled={isSigningIn}>
              <span className="ds-pill-button__icon" aria-hidden="true">
                <ChevronLeft size={18} />
              </span>
              <span>Back to application</span>
            </button>
          )}
        </div>
      </section>
    </main>
  );
};

const AuthLoadingPage = () => (
  <main className="auth-page ds-login-page">
    <section className="ds-login atlas-login" aria-labelledby="auth-loading-title">
      <LoginBrandRow />
      <h1 className="ds-login__title" id="auth-loading-title">
        Atlas Resumes
      </h1>
      <p className="ds-login__copy auth-loading" role="status">
        <Loader2 className="spin" size={16} />
        <span>Checking your session...</span>
      </p>
    </section>
  </main>
);

const AdminGate = ({ onBack }: { onBack: () => void }) => (
  <section className="auth-layout">
    <div className="panel auth-panel ds-panel">
      <div className="auth-mark muted">
        <ShieldCheck size={22} />
      </div>
      <span className="eyebrow ds-eyebrow">Admin only</span>
      <h2>Admin access required</h2>
      <p>Your account is signed in, but the admin flag is off for this user.</p>
      <button className="secondary-action ds-button" type="button" onClick={onBack}>
        <ChevronLeft size={16} />
        <span>Back to jobs</span>
      </button>
    </div>
  </section>
);

const CandidateDetailPanel = ({
  candidate,
  resumeStatus,
  onClose,
  onOpenResume,
  onDownloadResume
}: {
  candidate: StoredCandidate;
  resumeStatus: AsyncStatus;
  onClose: () => void;
  onOpenResume: () => void;
  onDownloadResume: () => void;
}) => {
  const extracted = candidate.extracted_profile;
  const skills = extracted?.skills?.length ? extracted.skills : candidate.skills ?? [];
  const experience = extracted?.experience ?? [];
  const education = extracted?.education ?? candidate.education ?? [];
  const scope = extracted?.managementScope ?? candidate.management_scope;
  const industries = extracted?.industries?.length ? extracted.industries : candidate.industries ?? [];
  const resumeBusy = resumeStatus === "working";

  return (
    <div className="candidate-detail">
      <div className="candidate-detail-head">
        <div className="avatar large">{candidate.full_name.slice(0, 1).toUpperCase()}</div>
        <div>
          <strong>{candidate.full_name}</strong>
          <span>{candidate.headline || candidate.current_title || extracted?.headline || "Candidate profile"}</span>
        </div>
        <button
          className="icon-action ds-button ds-button--icon"
          type="button"
          aria-label="Close candidate profile"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <div className="candidate-detail-actions">
        <button className="ds-button" type="button" onClick={onOpenResume} disabled={resumeBusy || !candidate.resume_path}>
          {resumeBusy ? <Loader2 className="spin" size={16} /> : <ExternalLink size={16} />}
          <span>Open resume</span>
        </button>
        <button className="ds-button" type="button" onClick={onDownloadResume} disabled={resumeBusy || !candidate.resume_path}>
          <Download size={16} />
          <span>Download</span>
        </button>
      </div>

      <div className="detail-section ds-detail-card">
        <span className="eyebrow ds-eyebrow">Profile</span>
        <p>{extracted?.summary || candidate.headline || "No profile summary stored yet."}</p>
      </div>

      <div className="detail-grid">
        <div>
          <span>Title</span>
          <strong>{candidate.current_title || extracted?.currentTitle || "Not specified"}</strong>
        </div>
        <div>
          <span>Experience</span>
          <strong>{candidate.years_experience ?? extracted?.yearsExperience ?? "Not specified"}</strong>
        </div>
        <div>
          <span>Email</span>
          <strong>{candidate.email || extracted?.email || "Not specified"}</strong>
        </div>
        <div>
          <span>Phone</span>
          <strong>{candidate.phone || extracted?.phone || "Not specified"}</strong>
        </div>
      </div>

      <div className="chip-row detail-chips">
        {candidate.job_title && <span className="ds-pill">{candidate.job_title}</span>}
        {candidate.seniority && <span className="ds-pill">{candidate.seniority}</span>}
        {candidate.location && <span className="ds-pill">{candidate.location}</span>}
        {industries.slice(0, 4).map((industry) => (
          <span className="ds-pill" key={industry}>{industry}</span>
        ))}
      </div>

      {scope && (
        <div className="detail-section ds-detail-card">
          <span className="eyebrow ds-eyebrow">Management</span>
          <p>
            {[scope.peopleManaged, scope.budget, scope.functions?.join(", "), scope.regions?.join(", ")]
              .filter(Boolean)
              .join(" / ") || "No management scope stored."}
          </p>
        </div>
      )}

      <div className="detail-section ds-detail-card">
        <span className="eyebrow ds-eyebrow">Skills</span>
        <div className="mini-list">
          {skills.slice(0, 6).map((skill) => (
            <span className="ds-pill" key={`${skill.name}-${skill.category}`}>{skill.name}</span>
          ))}
          {skills.length === 0 && <span className="ds-pill">No skills stored.</span>}
        </div>
      </div>

      <div className="detail-section ds-detail-card">
        <span className="eyebrow ds-eyebrow">Experience</span>
        <div className="timeline-list">
          {experience.slice(0, 4).map((role, index) => (
            <div key={`${role.company}-${role.title}-${index}`}>
              <strong>{role.title || "Role"}</strong>
              <span>{[role.company, role.startDate, role.endDate].filter(Boolean).join(" / ")}</span>
            </div>
          ))}
          {experience.length === 0 && <span>No experience stored.</span>}
        </div>
      </div>

      <div className="detail-section ds-detail-card">
        <span className="eyebrow ds-eyebrow">Education</span>
        <div className="timeline-list">
          {education.slice(0, 3).map((item, index) => (
            <div key={`${item.institution}-${item.degree}-${index}`}>
              <strong>{item.degree || item.field || "Education"}</strong>
              <span>{[item.institution, item.year].filter(Boolean).join(" / ")}</span>
            </div>
          ))}
          {education.length === 0 && <span>No education stored.</span>}
        </div>
      </div>
    </div>
  );
};

function App() {
  const requestedContentView = new URLSearchParams(window.location.search).get("page");
  const initialContentView: FooterContentView = isFooterContentView(requestedContentView)
    ? requestedContentView
    : "support";
  const [activeTab, setActiveTab] = useState<AppTab>(
    isFooterContentView(requestedContentView) ? "content" : "intake"
  );
  const [contentView, setContentView] = useState<FooterContentView>(initialContentView);
  const [systemView, setSystemView] = useState<SystemView>("resume-files");
  const [adminView, setAdminView] = useState<AdminView>("setup");
  const [adminMenuExpanded, setAdminMenuExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadRootRef = useRef<AlignedUploadRoot | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  const [profile, setProfile] = useState<CandidateProfile>(emptyCandidateProfile);
  const [extractStatus, setExtractStatus] = useState<AsyncStatus>("idle");
  const [saveStatus, setSaveStatus] = useState<AsyncStatus>("idle");
  const [searchStatus, setSearchStatus] = useState<AsyncStatus>("idle");
  const [resumeUrlStatus, setResumeUrlStatus] = useState<AsyncStatus>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [savedCandidate, setSavedCandidate] = useState<StoredCandidate | null>(null);
  const [selectedCandidate, setSelectedCandidate] = useState<StoredCandidate | null>(null);
  const [searchQuery, setSearchQuery] = useState("Find senior management candidates");
  const [searchResults, setSearchResults] = useState<StoredCandidate[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches
  );
  const sidebarNavRef = useRef<HTMLElement | null>(null);
  const sidebarRailPositionsRef = useRef<Map<string, DOMRect> | null>(null);
  const sidebarRailAnimationsRef = useRef<Animation[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [fieldConfig, setFieldConfig] = useState<ResumeFieldConfig[]>(DEFAULT_FIELD_CONFIG);
  const [configStatus, setConfigStatus] = useState<AsyncStatus>("idle");
  const [currentActivity, setCurrentActivity] = useState<ActivityEvent | null>(null);
  const [activityLog, setActivityLog] = useState<ActivityEvent[]>([]);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("loading");
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [loginHint, setLoginHint] = useState<LoginAccountHint | null>(null);
  const [googleSignInStatus, setGoogleSignInStatus] = useState<AsyncStatus>("idle");
  const [captchaSiteKey, setCaptchaSiteKey] = useState("");
  const [captchaStatus, setCaptchaStatus] = useState<AsyncStatus>("idle");
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const [intakeVerified, setIntakeVerified] = useState(false);
  const [intakeVerificationStatus, setIntakeVerificationStatus] = useState<AsyncStatus>("idle");
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [jobsStatus, setJobsStatus] = useState<AsyncStatus>("idle");
  const [jobsMenuExpanded, setJobsMenuExpanded] = useState(true);
  const [jobWorkArrangementFilter, setJobWorkArrangementFilter] = useState<JobWorkArrangement | "">("");
  const [jobEmploymentTypeFilter, setJobEmploymentTypeFilter] = useState<JobEmploymentType | "">("");
  const [jobForm, setJobForm] = useState<JobPostingInput>(emptyJobPostingInput);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [searchJobPostingId, setSearchJobPostingId] = useState("");
  const [searchViewMode, setSearchViewMode] = useState<"list" | "grid">("list");
  const [activeIntakeJob, setActiveIntakeJob] = useState<JobPosting | null>(null);
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [intakeJobStatus, setIntakeJobStatus] = useState<AsyncStatus>("idle");
  const [bigParserStatus, setBigParserStatus] = useState<AsyncStatus>("idle");
  const [bigParserRows, setBigParserRows] = useState<BigParserTestRow[]>([]);
  const [bigParserDataDictionary, setBigParserDataDictionary] = useState<BigParserColumnDictionaryEntry[]>([]);
  const [bigParserSelectedColumnKey, setBigParserSelectedColumnKey] = useState("");
  const [bigParserColumnDraft, setBigParserColumnDraft] = useState(emptyBigParserColumnForm);
  const [bigParserNewColumn, setBigParserNewColumn] = useState(emptyBigParserColumnForm);
  const [bigParserMissingColumns, setBigParserMissingColumns] = useState<string[]>([]);
  const [bigParserRefreshedAt, setBigParserRefreshedAt] = useState("");
  const [bigParserForm, setBigParserForm] = useState<BigParserTestInput>(emptyBigParserForm);

  const profileCompleteness = useMemo(() => {
    const checks = [
      profile.fullName,
      profile.email || profile.phone,
      profile.currentTitle,
      profile.summary,
      profile.skills.length,
      profile.experience.length
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [profile]);

  const enabled = (fieldKey: string) => isFieldEnabled(fieldConfig, fieldKey);
  const activeFieldCount = useMemo(() => fieldConfig.filter((field) => field.enabled).length, [fieldConfig]);
  const isAuthenticated = Boolean(currentUser);
  const isAdmin = Boolean(currentUser?.isAdmin);
  const requestedJobId = new URLSearchParams(window.location.search).get("jobId")?.trim() ?? "";
  const isAnonymousGateVisible =
    !isAuthenticated &&
    (activeTab === "search" ||
      activeTab === "system" ||
      activeTab === "admin" ||
      (activeTab === "intake" && !activeIntakeJob && (!requestedJobId || intakeJobStatus === "error")));
  const requiresCaptcha = !isAuthenticated;
  const openJobs = useMemo(
    () => jobs.filter((job) =>
      job.status === "open" &&
      (isAdmin || !job.isInternal) &&
      (!jobWorkArrangementFilter || job.workArrangement === jobWorkArrangementFilter) &&
      (!jobEmploymentTypeFilter || job.employmentType === jobEmploymentTypeFilter)
    ),
    [isAdmin, jobEmploymentTypeFilter, jobWorkArrangementFilter, jobs]
  );
  const canReviewApplication = Boolean(activeIntakeJob && reviewFile && profile.fullName);
  const selectedSearchJob = jobs.find((job) => job.id === searchJobPostingId) ?? null;
  const scopeLabel = selectedSearchJob?.title || "All Candidates";

  const setSidebarCollapsedWithMotion = useCallback((collapsed: boolean) => {
    const positions = new Map<string, DOMRect>();
    sidebarNavRef.current
      ?.querySelectorAll<HTMLElement>("[data-sidebar-rail-item]")
      .forEach((item) => {
        const key = item.dataset.sidebarRailItem;
        if (key) positions.set(key, item.getBoundingClientRect());
      });
    sidebarRailPositionsRef.current = positions;
    setSidebarCollapsed(collapsed);
  }, []);

  useLayoutEffect(() => {
    const previousPositions = sidebarRailPositionsRef.current;
    const nav = sidebarNavRef.current;
    sidebarRailPositionsRef.current = null;

    sidebarRailAnimationsRef.current.forEach((animation) => animation.cancel());
    sidebarRailAnimationsRef.current = [];

    if (!previousPositions || !nav || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const animations: Animation[] = [];
    nav.querySelectorAll<HTMLElement>("[data-sidebar-rail-item]").forEach((item, index) => {
      const key = item.dataset.sidebarRailItem;
      const previousPosition = key ? previousPositions.get(key) : undefined;
      if (!previousPosition) return;

      const nextPosition = item.getBoundingClientRect();
      const deltaX = previousPosition.left - nextPosition.left;
      const deltaY = previousPosition.top - nextPosition.top;
      if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) return;

      animations.push(item.animate(
        [
          { opacity: 0.72, transform: `translate(${deltaX}px, ${deltaY}px)` },
          { opacity: 1, transform: "translate(0, 0)" }
        ],
        {
          duration: 280,
          delay: index * 34,
          easing: "ease-in-out",
          fill: "backwards"
        }
      ));
    });
    sidebarRailAnimationsRef.current = animations;
    return () => animations.forEach((animation) => animation.cancel());
  }, [sidebarCollapsed]);

  const candidateScopeOptions = useMemo(
    () => [
      { value: "", label: "All candidates" },
      ...jobs.map((job) => ({ value: job.id, label: job.title }))
    ],
    [jobs]
  );
  const handleCandidateScopeChange = (nextValue: string) => {
    setSearchJobPostingId(nextValue);
    setSelectedCandidate(null);
  };
  const isWorking =
    extractStatus === "working" ||
    saveStatus === "working" ||
    searchStatus === "working" ||
    resumeUrlStatus === "working" ||
    configStatus === "working" ||
    jobsStatus === "working" ||
    intakeJobStatus === "working" ||
    captchaStatus === "working" ||
    bigParserStatus === "working";
  const bigParserBlankColumnCount = useMemo(
    () => bigParserDataDictionary.filter((column) => column.isBlank).length,
    [bigParserDataDictionary]
  );
  const bigParserEditableColumns = useMemo(
    () => bigParserDataDictionary.filter((column) => !column.isBlank),
    [bigParserDataDictionary]
  );
  const selectedBigParserColumn = useMemo(
    () =>
      bigParserEditableColumns.find((column) => getBigParserColumnKey(column) === bigParserSelectedColumnKey) ??
      bigParserEditableColumns[0] ??
      null,
    [bigParserEditableColumns, bigParserSelectedColumnKey]
  );
  const getBigParserColumnName = (columnId: string, fallback: string) =>
    bigParserDataDictionary.find((column) => column.id === columnId)?.name || fallback;
  const currentResumeName = uploadFile?.name || reviewFile?.name || savedCandidate?.resume_file_name || "";

  const recordActivity = (
    action: string,
    status: ActivityStatus,
    message: string,
    meta: Pick<Partial<ActivityEvent>, "detail" | "phase" | "statusCode"> = {}
  ) => {
    const event: ActivityEvent = {
      id: Date.now(),
      action,
      status,
      message,
      detail: meta.detail,
      phase: meta.phase,
      statusCode: meta.statusCode,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
      })
    };

    setCurrentActivity(event);
    setActivityLog((current) => [event, ...current].slice(0, 10));
    setStatusMessage(message);
  };

  const buildIntakeLink = (jobId: string) => {
    const url = new URL(window.location.origin);
    url.searchParams.set("jobId", jobId);
    return url.toString();
  };

  const hydrateJobForm = (job: JobPosting) => {
    setEditingJobId(job.id);
    setJobForm({
      title: job.title,
      shortDescription: job.shortDescription,
      externalPostUrl: job.externalPostUrl ?? "",
      workArrangement: job.workArrangement ?? "",
      employmentType: job.employmentType ?? "",
      isInternal: job.isInternal,
      status: job.status
    });
  };

  const applyBigParserSnapshot = (result: BigParserTestResponse) => {
    const dataDictionary = result.dataDictionary ?? [];
    setBigParserDataDictionary(dataDictionary);
    setBigParserSelectedColumnKey((currentKey) => {
      const editableColumns = dataDictionary.filter((column) => !column.isBlank);
      const nextColumn =
        editableColumns.find((column) => getBigParserColumnKey(column) === currentKey) ?? editableColumns[0];
      return nextColumn ? getBigParserColumnKey(nextColumn) : "";
    });
    setBigParserMissingColumns(result.missingColumns);
    setBigParserRows(result.rows);
    setBigParserRefreshedAt(result.refreshedAt);
  };

  useEffect(() => {
    if (!selectedBigParserColumn) {
      setBigParserColumnDraft(emptyBigParserColumnForm);
      return;
    }

    const selectedKey = getBigParserColumnKey(selectedBigParserColumn);
    if (bigParserSelectedColumnKey !== selectedKey) {
      setBigParserSelectedColumnKey(selectedKey);
    }

    setBigParserColumnDraft({
      name: selectedBigParserColumn.name,
      description: selectedBigParserColumn.description
    });
  }, [bigParserSelectedColumnKey, selectedBigParserColumn]);

  const handleBigParserRefresh = async () => {
    setBigParserStatus("working");
    recordActivity("BigParser test", "working", "Reading the test grid from BigParser.");

    try {
      const result = await fetchBigParserTest();
      applyBigParserSnapshot(result);
      setBigParserStatus("done");
      recordActivity("BigParser test", "done", `${result.rows.length} test rows loaded.`);
    } catch (error) {
      setBigParserStatus("error");
      const { message, ...meta } = getErrorActivity(error, "BigParser test grid failed to load.");
      recordActivity("BigParser test", "error", message, meta);
    }
  };

  const handleBigParserSetup = async () => {
    setBigParserStatus("working");
    recordActivity("BigParser setup", "working", "Creating missing test columns in BigParser.");

    try {
      const result = await setupBigParserTestColumns();
      applyBigParserSnapshot(result);
      setBigParserStatus("done");
      recordActivity("BigParser setup", "done", "BigParser test columns are ready.");
    } catch (error) {
      setBigParserStatus("error");
      const { message, ...meta } = getErrorActivity(error, "BigParser column setup failed.");
      recordActivity("BigParser setup", "error", message, meta);
    }
  };

  const handleBigParserColumnRename = async () => {
    if (!selectedBigParserColumn) {
      recordActivity("BigParser columns", "error", "Select a column before saving.");
      return;
    }

    const name = bigParserColumnDraft.name.trim();

    if (!name) {
      recordActivity("BigParser columns", "error", "Column name is required before saving.");
      return;
    }

    setBigParserStatus("working");
    recordActivity("BigParser columns", "working", `Saving ${name} in the data dictionary.`);

    try {
      const result = await renameBigParserColumn({
        columnId: selectedBigParserColumn.columnId,
        columnPosition: selectedBigParserColumn.position,
        existingColumnName: selectedBigParserColumn.name,
        name,
        description: bigParserColumnDraft.description.trim()
      });
      applyBigParserSnapshot(result);
      setBigParserStatus("done");
      recordActivity("BigParser columns", "done", `${name} is linked to column ${selectedBigParserColumn.position + 1}.`);
    } catch (error) {
      setBigParserStatus("error");
      const { message, ...meta } = getErrorActivity(error, "BigParser column rename failed.");
      recordActivity("BigParser columns", "error", message, meta);
    }
  };

  const handleBigParserColumnCreate = async () => {
    const name = bigParserNewColumn.name.trim();

    if (!name) {
      recordActivity("BigParser columns", "error", "Column name is required before adding a column.");
      return;
    }

    setBigParserStatus("working");
    recordActivity("BigParser columns", "working", `Claiming a blank column for ${name}.`);

    try {
      const result = await claimBigParserBlankColumn({
        name,
        description: bigParserNewColumn.description.trim()
      });
      applyBigParserSnapshot(result);
      setBigParserNewColumn(emptyBigParserColumnForm);
      setBigParserStatus("done");
      recordActivity("BigParser columns", "done", `${name} is now tracked in the data dictionary.`);
    } catch (error) {
      setBigParserStatus("error");
      const { message, ...meta } = getErrorActivity(error, "BigParser column create failed.");
      recordActivity("BigParser columns", "error", message, meta);
    }
  };

  const handleBigParserSave = async () => {
    if (!bigParserForm.name.trim()) {
      recordActivity("BigParser insert", "error", "Name is required before adding a test row.");
      return;
    }

    setBigParserStatus("working");
    recordActivity("BigParser insert", "working", `Adding ${bigParserForm.name.trim()} to the test grid.`);

    try {
      const result = await insertBigParserTestRow(bigParserForm);
      applyBigParserSnapshot(result);
      setBigParserForm(emptyBigParserForm);
      setBigParserStatus("done");
      recordActivity("BigParser insert", "done", "Test row saved to BigParser.");
    } catch (error) {
      setBigParserStatus("error");
      const { message, ...meta } = getErrorActivity(error, "BigParser row insert failed.");
      recordActivity("BigParser insert", "error", message, meta);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const loadCaptchaConfig = async () => {
      setCaptchaStatus("working");

      try {
        const result = await fetchCaptchaConfig();
        if (!cancelled) {
          setCaptchaSiteKey(result.siteKey);
          setCaptchaStatus("done");
        }
      } catch (error) {
        if (!cancelled) {
          setCaptchaSiteKey("");
          setCaptchaStatus("error");
          const { message, ...meta } = getErrorActivity(error, "Applicant verification is unavailable.");
          recordActivity("Applicant verification", "error", message, meta);
        }
      }
    };

    void loadCaptchaConfig();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const jobId = params.get("jobId")?.trim();
    if (!jobId) return;

    let cancelled = false;

    const loadIntakeContext = async () => {
      setIntakeJobStatus("working");
      recordActivity("Job context", "working", "Loading the job attached to this application link.");

      try {
        const result = await fetchIntakeContext(jobId);
        if (!cancelled) {
          setIntakeVerificationStatus("working");
          setActiveIntakeJob(result.job);
          setIntakeJobStatus("done");
          setActiveTab("intake");
          recordActivity("Job context", "done", `Application linked to ${result.job.title}.`);
        }
      } catch (error) {
        if (!cancelled) {
          setActiveIntakeJob(null);
          setIntakeJobStatus("error");
          const { message, ...meta } = getErrorActivity(error, "This application link is not available.");
          recordActivity("Job context", "error", message, meta);
        }
      }
    };

    void loadIntakeContext();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      setIntakeVerified(true);
      setIntakeVerificationStatus("done");
      return;
    }

    if (!activeIntakeJob) {
      setIntakeVerified(false);
      setIntakeVerificationStatus("idle");
      return;
    }

    let cancelled = false;
    const loadVerification = async () => {
      setIntakeVerificationStatus("working");
      try {
        const result = await fetchIntakeVerification(activeIntakeJob.id);
        if (cancelled) return;
        setIntakeVerified(result.verified);
        setIntakeVerificationStatus(result.verified ? "done" : "idle");
      } catch {
        if (cancelled) return;
        setIntakeVerified(false);
        setIntakeVerificationStatus("idle");
      }
    };

    void loadVerification();
    return () => {
      cancelled = true;
    };
  }, [activeIntakeJob, isAuthenticated]);

  useEffect(() => {
    let cancelled = false;

    const loadFieldConfig = async () => {
      setConfigStatus("working");
      recordActivity("Field config", "working", "Loading admin extraction fields from Supabase.");

      try {
        const result = await fetchFieldConfig();
        if (!cancelled) {
          setFieldConfig(mergeFieldConfig(result.fields));
          setConfigStatus("done");
          recordActivity("Field config", "done", "Admin extraction fields loaded.");
        }
      } catch (error) {
        if (!cancelled) {
          setFieldConfig(DEFAULT_FIELD_CONFIG);
          setConfigStatus("error");
          const { message, ...meta } = getErrorActivity(error, "Field settings are using local defaults.");
          recordActivity("Field config", "error", message, meta);
        }
      }
    };

    void loadFieldConfig();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadSession = async () => {
      setAuthStatus("loading");
      let user: AuthUser | null = null;

      try {
        const result = await fetchCurrentUser();
        user = result.user;
      } catch {
        user = null;
      }

      if (cancelled) return;

      if (user) {
        setCurrentUser(user);
        setLoginHint(toLoginAccountHint(user));
        setAuthStatus("authenticated");
        return;
      }

      try {
        const result = await fetchLoginHint();
        if (!cancelled) setLoginHint(result.account);
      } catch {
        if (!cancelled) setLoginHint(null);
      } finally {
        if (!cancelled) {
          setCurrentUser(null);
          setAuthStatus("anonymous");
        }
      }
    };

    void loadSession();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      setJobs([]);
      setJobsStatus("idle");
      setSearchJobPostingId("");
      return;
    }

    let cancelled = false;

    const loadJobs = async () => {
      setJobsStatus("working");

      try {
        const result = await fetchJobPostings();
        if (!cancelled) {
          setJobs(result.jobs);
          setJobsStatus("done");
        }
      } catch (error) {
        if (!cancelled) {
          setJobsStatus("error");
          const { message, ...meta } = getErrorActivity(error, "Job postings failed to load.");
          recordActivity("Job postings", "error", message, meta);
        }
      }
    };

    void loadJobs();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (activeTab !== "admin" || adminView !== "bigparser" || !isAdmin || bigParserStatus !== "idle") return;
    void handleBigParserRefresh();
  }, [activeTab, adminView, bigParserStatus, isAdmin]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("authError");
    if (!authError) return;

    recordActivity("Google sign-in", "error", authError);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (event.key === "Escape") {
        setPaletteOpen(false);
        setAccountMenuOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      setPaletteQuery("");
      setPaletteIndex(0);
    }
  }, [paletteOpen]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      window.AlignedScrollbar?.init(document);
      document.querySelectorAll<HTMLElement>("[data-ds-scrollbar]").forEach((scroller) => {
        window.AlignedScrollbar?.update(scroller);
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, activityLog.length, adminMenuExpanded, authStatus, jobs.length, jobsMenuExpanded, paletteOpen, searchResults.length, sidebarCollapsed]);

  const paletteCommands = useMemo<PaletteCommand[]>(
    () =>
      [
      { id: "go-intake", label: "Go to Jobs", hint: "Navigate", icon: BriefcaseBusiness, run: () => setActiveTab("intake") },
      { id: "go-review", label: "Go to Candidate Review", hint: "Navigate", icon: UserRound, run: () => setActiveTab("review") },
      isAdmin
        ? { id: "go-search", label: "Go to Candidate Search", hint: "Navigate", icon: Search, run: () => setActiveTab("search") }
        : null,
      isAdmin
        ? { id: "go-admin", label: "Go to Admin Console", hint: "Navigate", icon: Settings, run: () => setActiveTab("admin") }
        : null,
      { id: "add-resume", label: "Add resume", hint: "Action", icon: Plus, run: () => setActiveTab("intake") },
      {
        id: "toggle-sidebar",
        label: sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar",
        hint: "Action",
        icon: PanelLeft,
        run: () => setSidebarCollapsedWithMotion(!sidebarCollapsed)
      }
    ].filter(Boolean) as PaletteCommand[],
    [isAdmin, setSidebarCollapsedWithMotion, sidebarCollapsed]
  );

  const filteredPaletteCommands = useMemo(() => {
    const query = paletteQuery.trim().toLowerCase();
    if (!query) return paletteCommands;
    return paletteCommands.filter((command) => command.label.toLowerCase().includes(query));
  }, [paletteCommands, paletteQuery]);

  const runPaletteCommand = (command: PaletteCommand) => {
    setPaletteOpen(false);
    command.run();
  };

  const handleSignIn = (intent: LoginIntent = "another") => {
    const params = new URLSearchParams({ intent });
    window.location.href = `/api/auth/google/start?${params.toString()}`;
  };

  const handleClearLoginHint = async () => {
    try {
      await clearLoginHint();
      setLoginHint(null);
      setGoogleSignInStatus("idle");
    } catch (error) {
      const { message, ...meta } = getErrorActivity(error, "Saved account could not be cleared.");
      recordActivity("Google sign-in", "error", message, meta);
    }
  };

  const handleIntakeVerification = async (token: string) => {
    if (!activeIntakeJob) return;

    setIntakeVerificationStatus("working");
    try {
      const result = await verifyIntakeAccess(activeIntakeJob.id, token);
      setIntakeVerified(result.verified);
      setIntakeVerificationStatus(result.verified ? "done" : "error");
      if (result.verified) {
        recordActivity("Applicant verification", "done", "Application access verified.");
      }
    } catch (error) {
      setIntakeVerified(false);
      setIntakeVerificationStatus("error");
      setCaptchaResetSignal((value) => value + 1);
      const { message, ...meta } = getErrorActivity(error, "Applicant verification failed.");
      recordActivity("Applicant verification", "error", message, meta);
    }
  };

  const handleLogout = async () => {
    setAuthStatus("loading");

    try {
      await logoutCurrentUser();
      if (currentUser) setLoginHint(toLoginAccountHint(currentUser));
      setIntakeVerified(false);
      setIntakeVerificationStatus(activeIntakeJob ? "working" : "idle");
      setCurrentUser(null);
      setAuthStatus("anonymous");
      setActiveTab("intake");
      if (!new URLSearchParams(window.location.search).get("jobId")) {
        setActiveIntakeJob(null);
      }
      recordActivity("Google sign-in", "done", "Signed out.");
    } catch (error) {
      setAuthStatus(currentUser ? "authenticated" : "anonymous");
      const { message, ...meta } = getErrorActivity(error, "Sign out failed.");
      recordActivity("Google sign-in", "error", message, meta);
    }
  };

  useEffect(() => {
    if (authStatus !== "anonymous" || currentUser || loginHint || !isAnonymousGateVisible) return;

    let cancelled = false;

    const startBrowserPrompt = async () => {
      try {
        const config = await fetchGoogleCredentialConfig();
        const google = await loadGoogleIdentityServices();
        if (cancelled) return;

        google.accounts.id.initialize({
          client_id: config.clientId,
          nonce: config.nonce,
          use_fedcm_for_prompt: true,
          context: "signin",
          auto_select: false,
          callback: (response) => {
            if (!response.credential || cancelled) return;

            setGoogleSignInStatus("working");
            void exchangeGoogleCredential(response.credential)
              .then((result) => {
                if (cancelled) return;
                setCurrentUser(result.user);
                setLoginHint(toLoginAccountHint(result.user));
                setGoogleSignInStatus("done");
                setAuthStatus("authenticated");
                recordActivity("Google sign-in", "done", `Signed in as ${result.user.email}.`);
              })
              .catch((error) => {
                if (cancelled) return;
                setGoogleSignInStatus("error");
                const { message, ...meta } = getErrorActivity(error, "Google sign-in failed.");
                recordActivity("Google sign-in", "error", message, meta);
              });
          }
        });
        google.accounts.id.prompt();
      } catch {
        if (!cancelled) setGoogleSignInStatus("error");
      }
    };

    void startBrowserPrompt();

    return () => {
      cancelled = true;
      window.google?.accounts.id.cancel();
    };
  }, [authStatus, currentUser, isAnonymousGateVisible, loginHint]);

  const handleExtract = async (selectedFile?: File) => {
    if (!activeIntakeJob) {
      setExtractStatus("error");
      recordActivity("Job context", "error", "Select an open job posting before processing a resume.");
      return;
    }

    const fileForReview = selectedFile ?? uploadFile;
    if (!fileForReview) {
      setExtractStatus("error");
      recordActivity("Resume extraction", "error", "Choose a resume file first.");
      return;
    }

    if (requiresCaptcha && !intakeVerified) {
      setExtractStatus("error");
      recordActivity("Applicant verification", "error", "Complete the verification challenge before extraction.");
      return;
    }

    const jobForReview = activeIntakeJob;
    setExtractStatus("working");
    uploadRootRef.current?.dsUpload?.setUploading();
    uploadRootRef.current?.dsUpload?.setProgress(42);
    recordActivity("Resume extraction", "working", `Processing resume for ${jobForReview.title}.`);

    try {
      const result = await extractResume(fileForReview, {
        jobPostingId: jobForReview.id
      });
      if (result.fieldConfig) {
        setFieldConfig(mergeFieldConfig(result.fieldConfig));
      }
      setActiveIntakeJob(result.job);
      setReviewFile(fileForReview);
      setUploadFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setProfile(normalizeCandidateProfile(result.profile));
      setExtractStatus("done");
      uploadRootRef.current?.dsUpload?.setSuccess("Extraction complete");
      recordActivity("Resume extraction", "done", "Extraction complete. Review the profile before saving.");
      setActiveTab("review");
    } catch (error) {
      setExtractStatus("error");
      uploadRootRef.current?.dsUpload?.setProgress(0);
      uploadRootRef.current?.dsUpload?.setState("selected");
      const { message, ...meta } = getErrorActivity(error, "Extraction failed.");
      recordActivity("Resume extraction", "error", message, meta);
    }
  };

  const handleSave = async () => {
    if (!activeIntakeJob) {
      setSaveStatus("error");
      recordActivity("Job context", "error", "Select an open job posting before saving a resume.");
      return;
    }

    if (!reviewFile) {
      setSaveStatus("error");
      recordActivity("Candidate save", "error", "The original resume file is required for Supabase Storage.");
      return;
    }

    if (requiresCaptcha && !intakeVerified) {
      setSaveStatus("error");
      recordActivity("Applicant verification", "error", "Complete the verification challenge before saving.");
      return;
    }

    setSaveStatus("working");
    recordActivity("Candidate save", "working", "Saving the resume, profile, and vector embedding.");

    try {
      const result = await saveCandidate(reviewFile, profile, {
        jobPostingId: activeIntakeJob.id
      });
      const candidateWithJob = {
        ...result.candidate,
        job_title: activeIntakeJob.title
      };
      setSavedCandidate(candidateWithJob);
      setSelectedCandidate(candidateWithJob);
      setReviewFile(null);
      setSaveStatus("done");
      recordActivity("Candidate save", "done", "Candidate saved to Supabase.");
      if (isAdmin) {
        setActiveTab("search");
      } else {
        setActiveIntakeJob(null);
        setActiveTab("intake");
      }
    } catch (error) {
      setSaveStatus("error");
      const { message, ...meta } = getErrorActivity(error, "Save failed.");
      recordActivity("Candidate save", "error", message, meta);
    }
  };

  const handleSelectedFile = (file: File | null) => {
    if (!file) return false;

    if (!activeIntakeJob) {
      setUploadFile(null);
      setExtractStatus("error");
      recordActivity("Job context", "error", "Select an open job posting before choosing a resume.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return false;
    }

    if (!isAllowedResumeFile(file)) {
      setUploadFile(null);
      setExtractStatus("error");
      recordActivity("Resume upload", "error", "Upload a PDF, DOCX, TXT, or Markdown resume.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      return false;
    }

    setUploadFile(file);
    setReviewFile(null);
    setSavedCandidate(null);
    setSelectedCandidate(null);
    setProfile(emptyCandidateProfile());
    setExtractStatus("idle");
    setSaveStatus("idle");
    setResumeUrlStatus("idle");
    recordActivity("Resume upload", "done", `${file.name} is ready for extraction.`);
    return true;
  };

  const clearUploadSelection = () => {
    setUploadFile(null);
    setExtractStatus("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const resetIntakeApplication = () => {
    uploadRootRef.current?.dsUpload?.reset();
    setUploadFile(null);
    setReviewFile(null);
    setProfile(emptyCandidateProfile());
    setExtractStatus("idle");
    setSaveStatus("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const startEasyApply = (job: JobPosting) => {
    resetIntakeApplication();
    setActiveIntakeJob(job);
    setExpandedJobId(job.id);
    recordActivity("Job context", "done", `Easy Apply opened for ${job.title}.`);
  };

  const returnToOpenJobs = () => {
    resetIntakeApplication();
    setActiveIntakeJob(null);
    recordActivity("Job context", "done", "Returned to open positions.");
  };

  const openCareers = () => {
    resetIntakeApplication();
    setActiveIntakeJob(null);
    setActiveTab("intake");
    window.history.replaceState(null, "", window.location.pathname);
  };

  const openContent = (view: FooterContentView) => {
    setContentView(view);
    setActiveTab("content");
    const params = new URLSearchParams({ page: view });
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  };

  const openSystemStatus = () => {
    if (!isAdmin) return;
    setSystemView("api-health");
    setActiveTab("system");
    window.history.replaceState(null, "", window.location.pathname);
  };

  const renderAppFooter = (sidebarState: "none" | "expanded" | "collapsed" = "none") => (
    <AppFooter
      isAdmin={isAdmin}
      sidebarState={sidebarState}
      onCareers={openCareers}
      onContent={openContent}
      onSystemStatus={openSystemStatus}
    />
  );

  useEffect(() => {
    if (activeTab !== "intake" || !uploadRootRef.current) return;

    const root = uploadRootRef.current;
    const upload = window.AlignedUpload?.create(root);
    if (!upload) return;

    const onFileSelected = (event: Event) => {
      const file = (event as CustomEvent<{ file?: File }>).detail?.file ?? null;
      if (!handleSelectedFile(file)) upload.reset();
    };
    const onSubmit = (event: Event) => {
      event.preventDefault();
      const file = (event as CustomEvent<{ file?: File }>).detail?.file;
      if (file) void handleExtract(file);
    };
    const onReset = () => clearUploadSelection();

    root.addEventListener("ds-upload:file-selected", onFileSelected);
    root.addEventListener("ds-upload:submit", onSubmit);
    root.addEventListener("ds-upload:reset", onReset);
    return () => {
      root.removeEventListener("ds-upload:file-selected", onFileSelected);
      root.removeEventListener("ds-upload:submit", onSubmit);
      root.removeEventListener("ds-upload:reset", onReset);
    };
  }, [activeTab, activeIntakeJob?.id, intakeVerified]);

  const handleSearch = async () => {
    if (!isAuthenticated) {
      setActiveTab("search");
      setSearchStatus("error");
      recordActivity("Candidate search", "error", "Sign in with Google to search saved candidates.");
      return;
    }

    if (searchQuery.trim().length < 3) {
      setSearchStatus("error");
      recordActivity("Candidate search", "error", "Enter at least 3 characters before searching.");
      return;
    }

    setSearchStatus("working");
    recordActivity(
      "Candidate search",
      "working",
      selectedSearchJob
        ? `Searching candidate vectors for ${selectedSearchJob.title}.`
        : "Generating a query embedding and searching candidate vectors."
    );

    try {
      const result = await searchCandidates(searchQuery, searchJobPostingId || null);
      setSearchResults(result.results);
      setSelectedCandidate(result.results[0] ?? null);
      setSearchStatus("done");
      recordActivity("Candidate search", "done", `${result.results.length} matching candidates returned.`);
    } catch (error) {
      setSearchStatus("error");
      const { message, ...meta } = getErrorActivity(error, "Search failed.");
      recordActivity("Candidate search", "error", message, meta);
    }
  };

  const handleNewJob = () => {
    setEditingJobId(null);
    setJobForm(emptyJobPostingInput());
  };

  const handleJobSave = async () => {
    if (!isAdmin) {
      setJobsStatus("error");
      recordActivity("Job postings", "error", "Admin access is required to save job postings.");
      return;
    }

    if (!jobForm.title.trim()) {
      setJobsStatus("error");
      recordActivity("Job postings", "error", "Job title is required.");
      return;
    }

    setJobsStatus("working");
    recordActivity("Job postings", "working", editingJobId ? "Updating job posting." : "Creating job posting.");

    try {
      const result = await saveJobPosting(jobForm, editingJobId);
      setJobs((current) => {
        const withoutSaved = current.filter((job) => job.id !== result.job.id);
        return [result.job, ...withoutSaved];
      });
      hydrateJobForm(result.job);
      setJobsStatus("done");
      recordActivity("Job postings", "done", `${result.job.title} is ready for intake links.`);
    } catch (error) {
      setJobsStatus("error");
      const { message, ...meta } = getErrorActivity(error, "Job posting failed to save.");
      recordActivity("Job postings", "error", message, meta);
    }
  };

  const handleCopyIntakeLink = async (job: JobPosting) => {
    try {
      await navigator.clipboard.writeText(buildIntakeLink(job.id));
      recordActivity("Intake link", "done", `Copied application link for ${job.title}.`);
    } catch (error) {
      const { message, ...meta } = getErrorActivity(error, "Could not copy the application link.");
      recordActivity("Intake link", "error", message, meta);
    }
  };

  const toggleFieldConfig = (fieldKey: string, key: "enabled" | "required") => {
    setFieldConfig((current) =>
      mergeFieldConfig(
        current.map((field) =>
          field.fieldKey === fieldKey
            ? {
                ...field,
                [key]: !field[key],
                required: key === "enabled" && field.enabled ? false : field.required
              }
            : field
        )
      )
    );
  };

  const handleFieldConfigSave = async () => {
    if (!isAdmin) {
      setConfigStatus("error");
      recordActivity("Field config", "error", "Admin access is required to save field settings.");
      return;
    }

    setConfigStatus("working");
    recordActivity("Field config", "working", "Saving admin field settings.");

    try {
      const result = await updateFieldConfig(fieldConfig);
      setFieldConfig(mergeFieldConfig(result.fields));
      setConfigStatus("done");
      recordActivity("Field config", "done", "Admin field settings saved.");
    } catch (error) {
      setConfigStatus("error");
      const { message, ...meta } = getErrorActivity(error, "Field settings failed to save.");
      recordActivity("Field config", "error", message, meta);
    }
  };

  const handleResumeLink = async (candidate: StoredCandidate, mode: "open" | "download") => {
    if (!isAuthenticated) {
      setActiveTab("search");
      setResumeUrlStatus("error");
      recordActivity("Resume file", "error", "Sign in with Google to open saved resume files.");
      return;
    }

    const pendingWindow = mode === "open" ? window.open("", "_blank", "noopener,noreferrer") : null;
    setResumeUrlStatus("working");
    recordActivity("Resume file", "working", `Preparing ${mode === "open" ? "resume preview" : "resume download"} link.`);

    try {
      const result = await fetchResumeUrl(candidate.id, mode === "download");
      if (mode === "open") {
        if (pendingWindow) {
          pendingWindow.location.href = result.url;
        } else {
          window.open(result.url, "_blank", "noopener,noreferrer");
        }
      } else {
        const anchor = document.createElement("a");
        anchor.href = result.url;
        anchor.download = result.fileName || candidate.resume_file_name || "resume";
        anchor.rel = "noopener noreferrer";
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
      }

      setResumeUrlStatus("done");
      recordActivity("Resume file", "done", "Secure resume link created.");
    } catch (error) {
      if (pendingWindow) {
        pendingWindow.close();
      }
      setResumeUrlStatus("error");
      const { message, ...meta } = getErrorActivity(error, "Resume link failed.");
      recordActivity("Resume file", "error", message, meta);
    }
  };

  const updateSkill = (index: number, value: CandidateSkill) => {
    setProfile((current) => ({
      ...current,
      skills: current.skills.map((skill, skillIndex) => (skillIndex === index ? value : skill))
    }));
  };

  const updateExperience = (index: number, value: CandidateExperience) => {
    setProfile((current) => ({
      ...current,
      experience: current.experience.map((role, roleIndex) => (roleIndex === index ? value : role))
    }));
  };

  if (authStatus === "loading" && !currentUser) {
    return <div className="app-shell app-shell--standalone"><AuthLoadingPage />{renderAppFooter()}</div>;
  }

  if (!isAuthenticated && requestedJobId && !activeIntakeJob && intakeJobStatus !== "error") {
    return <div className="app-shell app-shell--standalone"><AuthLoadingPage />{renderAppFooter()}</div>;
  }

  if (!isAuthenticated && activeIntakeJob && !intakeVerified) {
    return (
      <div className="app-shell app-shell--standalone">
        <IntakeVerificationPage
          job={activeIntakeJob}
          captchaSiteKey={captchaSiteKey}
          captchaStatus={captchaStatus}
          verificationStatus={intakeVerificationStatus}
          resetSignal={captchaResetSignal}
          onToken={(token) => void handleIntakeVerification(token)}
          onError={(message) => {
            setIntakeVerificationStatus("error");
            if (message.includes("script") || message.includes("loaded")) setCaptchaStatus("error");
            recordActivity("Applicant verification", "error", message);
          }}
        />
        {renderAppFooter()}
      </div>
    );
  }

  const anonymousGate = !isAuthenticated
    ? activeTab === "search"
      ? { title: "Sign in to search candidates", body: "Candidate search and resume links are available to signed-in users." }
      : activeTab === "system"
        ? { title: "Sign in for system access", body: "System diagnostics are protected by your administrator account." }
      : activeTab === "admin"
        ? { title: "Sign in for admin access", body: "Admin configuration is protected by your account flag." }
        : activeTab === "intake" && !activeIntakeJob
          ? {
              title: "Use a secure application link",
              body: "Resume submission is only available from an active job link. Sign in to choose an open job posting."
            }
          : null
    : null;

  if (anonymousGate) {
    return (
      <div className="app-shell app-shell--standalone">
        <AuthPage
          title={anonymousGate.title}
          body={anonymousGate.body}
          authStatus={authStatus}
          accountHint={loginHint}
          googleSignInStatus={googleSignInStatus}
          onContinue={() => handleSignIn(loginHint ? "continue" : "another")}
          onAnotherAccount={() => handleSignIn("another")}
          onCreateAccount={() => handleSignIn("create")}
          onClearAccount={() => void handleClearLoginHint()}
          onBack={activeIntakeJob ? () => setActiveTab("intake") : undefined}
        />
        {renderAppFooter()}
      </div>
    );
  }

  return (
    <main className="app-shell">
      <section className={`workspace ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
          <aside
            className={`ds-side-panel atlas-side-panel ${sidebarCollapsed ? "is-collapsed" : ""}`}
            data-ds-side-menu
            data-side-menu-theme="aligned"
            aria-label="Primary navigation"
          >
            <header className="ds-side-header atlas-side-header">
              <Layers3
                className="ds-side-brand-mark ds-site-icon ds-site-icon--topbar atlas-side-brand-mark"
                aria-hidden="true"
              />
              <div className="ds-side-brand-name">Atlas Resumes</div>
              <button
                className="collapse-button ds-context-trigger"
                type="button"
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setSidebarCollapsedWithMotion(!sidebarCollapsed)}
                title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
              </button>
            </header>

            <div className="atlas-side-nav-frame" data-ds-scrollbar>
              <nav ref={sidebarNavRef} className="ds-side-nav atlas-side-nav" aria-label="Primary" data-ds-scrollbar-viewport>
              <button
                className="sidebar-search atlas-side-search ds-top-action"
                type="button"
                aria-label="Quick search"
                aria-hidden={sidebarCollapsed}
                tabIndex={sidebarCollapsed ? -1 : undefined}
                title={!sidebarCollapsed ? "Quick search" : undefined}
                onClick={() => setPaletteOpen(true)}
              >
                <Search size={16} />
                <span>Quick search...</span>
                <kbd>Ctrl K</kbd>
              </button>

              <div className="ds-side-section-label">Workflow</div>
              <button
                className={`ds-side-item ${activeTab === "intake" ? "is-active" : ""}`}
                data-sidebar-rail-item="jobs"
                type="button"
                aria-label="Jobs"
                title={sidebarCollapsed ? "Jobs" : undefined}
                aria-expanded={jobsMenuExpanded}
                aria-controls="jobs-side-submenu"
                aria-current={activeTab === "intake" ? "page" : undefined}
                onClick={() => {
                  setActiveTab("intake");
                  setJobsMenuExpanded((expanded) => activeTab === "intake" ? !expanded : true);
                }}
              >
                <BriefcaseBusiness className="ds-side-icon" aria-hidden="true" />
                <span className="ds-side-item-label">Jobs</span>
                <i className="ds-side-chevron" aria-hidden="true" />
              </button>
              <div
                className="ds-side-submenu atlas-workflow-submenu"
                id="jobs-side-submenu"
                data-state={jobsMenuExpanded ? "expanded" : "collapsed"}
                aria-hidden={!jobsMenuExpanded}
              >
                <button
                  className={`ds-side-subitem ${activeTab === "review" ? "is-active" : ""}`}
                  type="button"
                  aria-current={activeTab === "review" ? "page" : undefined}
                  onClick={() => {
                    setActiveTab("review");
                    setJobsMenuExpanded(true);
                  }}
                >
                  <span className="ds-side-subitem-label">Review application</span>
                </button>
              </div>

              {isAdmin && (
                <>
                  <div className="ds-side-section-label">System</div>
                  <button className={`ds-side-item ${activeTab === "search" ? "is-active" : ""}`} data-sidebar-rail-item="candidate-search" type="button" aria-label="Candidate Search" title={sidebarCollapsed ? "Candidate Search" : undefined} aria-current={activeTab === "search" ? "page" : undefined} onClick={() => setActiveTab("search")}>
                    <Search className="ds-side-icon" aria-hidden="true" />
                    <span className="ds-side-item-label">Candidate Search</span>
                  </button>
                  <button className={`ds-side-item ${activeTab === "system" && systemView === "resume-files" ? "is-active" : ""}`} data-sidebar-rail-item="resume-files" type="button" aria-label="Resume Files" title={sidebarCollapsed ? "Resume Files" : undefined} onClick={() => { setActiveTab("system"); setSystemView("resume-files"); }}>
                    <FileText className="ds-side-icon" aria-hidden="true" />
                    <span className="ds-side-item-label">Resume Files</span>
                  </button>
                  <button className={`ds-side-item ${activeTab === "system" && systemView === "vector-store" ? "is-active" : ""}`} data-sidebar-rail-item="vector-store" type="button" aria-label="Vector Store" title={sidebarCollapsed ? "Vector Store" : undefined} onClick={() => { setActiveTab("system"); setSystemView("vector-store"); }}>
                    <Database className="ds-side-icon" aria-hidden="true" />
                    <span className="ds-side-item-label">Vector Store</span>
                  </button>
                  <button className={`ds-side-item ${activeTab === "system" && systemView === "api-health" ? "is-active" : ""}`} data-sidebar-rail-item="api-health" type="button" aria-label="API Health" title={sidebarCollapsed ? "API Health" : undefined} onClick={() => { setActiveTab("system"); setSystemView("api-health"); }}>
                    <ShieldCheck className="ds-side-icon" aria-hidden="true" />
                    <span className="ds-side-item-label">API Health</span>
                  </button>
                  <button
                    className={`ds-side-item ${activeTab === "admin" ? "is-active" : ""}`}
                    data-sidebar-rail-item="admin-console"
                    type="button"
                    aria-label="Admin Console"
                    title={sidebarCollapsed ? "Admin Console" : undefined}
                    data-ds-side-toggle
                    aria-expanded={adminMenuExpanded}
                    aria-controls="admin-side-submenu"
                    aria-current={activeTab === "admin" ? "page" : undefined}
                    onClick={() => {
                      if (sidebarCollapsed) {
                        setSidebarCollapsedWithMotion(false);
                        return;
                      }
                      if (activeTab === "admin") {
                        setAdminMenuExpanded((expanded) => !expanded);
                        return;
                      }

                      setActiveTab("admin");
                      setAdminView("setup");
                      setAdminMenuExpanded(true);
                    }}
                  >
                    <Settings className="ds-side-icon" aria-hidden="true" />
                    <span className="ds-side-item-label">Admin Console</span>
                    <i className="ds-side-chevron" aria-hidden="true" />
                  </button>
                  <div
                    className="ds-side-submenu atlas-admin-submenu"
                    id="admin-side-submenu"
                    data-state={adminMenuExpanded ? "expanded" : "collapsed"}
                    aria-hidden={!adminMenuExpanded}
                  >
                    <button
                      className={`ds-side-subitem ${adminView === "pipeline" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "pipeline" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("pipeline");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">Pipeline dashboard</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "workers" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "workers" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("workers");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">Worker controls</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "cli" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "cli" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("cli");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">CLI download &amp; guide</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "setup" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "setup" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("setup");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">Recruiting setup</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "bulk" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "bulk" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("bulk");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">Bulk Import</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "bigparser" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "bigparser" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("bigparser");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">BigParser Test</span>
                    </button>
                    <button
                      className={`ds-side-subitem ${adminView === "content" ? "is-active" : ""}`}
                      type="button"
                      aria-current={activeTab === "admin" && adminView === "content" ? "page" : undefined}
                      onClick={() => {
                        setActiveTab("admin");
                        setAdminView("content");
                        setAdminMenuExpanded(true);
                      }}
                    >
                      <span className="ds-side-subitem-label">Help content</span>
                    </button>
                  </div>
                </>
              )}
              </nav>
              <span className="ds-scrollbar__track" aria-hidden="true">
                <span className="ds-scrollbar__thumb"></span>
              </span>
            </div>

            <footer className="ds-side-footer atlas-side-footer">
              <div className="sidebar-stat">
                <div className="sidebar-stat-head">
                  <span>Profile readiness</span>
                  <MoreHorizontal size={16} />
                </div>
                <strong>{profileCompleteness}%</strong>
                <div className="progress-track">
                  <div style={{ width: `${profileCompleteness}%` }} />
                </div>
                <small>{currentResumeName || "No resume selected"}</small>
              </div>
              {currentUser ? (
                <div className="account-menu-wrap sidebar-account-wrap">
                  <button
                    className="ds-side-account"
                    type="button"
                    aria-label={`Manage account for ${currentUser.fullName || currentUser.email}`}
                    aria-haspopup="menu"
                    aria-expanded={accountMenuOpen}
                    aria-controls="atlas-account-menu"
                    onClick={() => setAccountMenuOpen((open) => !open)}
                  >
                    {currentUser.avatarUrl ? (
                      <img className="ds-side-account__avatar" src={currentUser.avatarUrl} alt="" />
                    ) : (
                      <span className="ds-side-account__avatar">{currentUser.email.slice(0, 1).toUpperCase()}</span>
                    )}
                    <span className="ds-side-account__identity">
                      <strong className="ds-side-account__name">{currentUser.fullName || currentUser.email}</strong>
                      <span className="ds-side-account__email">{currentUser.email}</span>
                    </span>
                    <span className="ds-side-account__role ds-pill">{currentUser.isAdmin ? "Admin" : "User"}</span>
                  </button>
                  {accountMenuOpen && (
                    <>
                      <div className="menu-backdrop" onClick={() => setAccountMenuOpen(false)} />
                      <div
                        className="account-menu ds-context-menu is-open"
                        id="atlas-account-menu"
                        role="menu"
                        aria-label="Account"
                      >
                        <div className="account-menu-head">
                          {currentUser.avatarUrl ? (
                            <img src={currentUser.avatarUrl} alt="" />
                          ) : (
                            <span className="account-avatar">{currentUser.email.slice(0, 1).toUpperCase()}</span>
                          )}
                          <div>
                            <strong>{currentUser.fullName || currentUser.email}</strong>
                            <span>{currentUser.email}</span>
                          </div>
                          <em className="role-badge ds-pill">{currentUser.isAdmin ? "Admin" : "User"}</em>
                        </div>
                        <button
                          className="ds-context-menu__item"
                          role="menuitem"
                          type="button"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            void handleLogout();
                          }}
                        >
                          <LogOut size={16} />
                          <span>Sign out</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <button
                  className="login-button ds-button"
                  type="button"
                  onClick={() => handleSignIn(loginHint ? "continue" : "another")}
                >
                  {authStatus === "loading" ? <Loader2 className="spin" size={16} /> : <LogIn size={16} />}
                  <span>{authStatus === "loading" ? "Checking" : "Sign in"}</span>
                </button>
              )}
            </footer>
          </aside>

        <section className="content">
          <header className="dashboard-header ds-bar">
            <div className="header-left">
              {sidebarCollapsed && (
                <button className="mobile-sidebar-expand ds-context-trigger" type="button" aria-label="Expand sidebar" onClick={() => setSidebarCollapsedWithMotion(false)}>
                  <ChevronRight size={16} />
                </button>
              )}
              {activeTab === "intake" && !activeIntakeJob && (
                <JobFiltersMenu
                  workArrangement={jobWorkArrangementFilter}
                  employmentType={jobEmploymentTypeFilter}
                  onWorkArrangementChange={setJobWorkArrangementFilter}
                  onEmploymentTypeChange={setJobEmploymentTypeFilter}
                />
              )}
              {activeTab === "search" && isAdmin && (
                <SelectMenu
                  id="header-candidate-scope-menu"
                  value={searchJobPostingId}
                  options={candidateScopeOptions}
                  onChange={handleCandidateScopeChange}
                  className="scope-switch-menu"
                  triggerClassName="scope-switch ds-top-action"
                  triggerContent={
                    <>
                      <span>{scopeLabel}</span>
                      <ChevronsUpDown size={16} />
                    </>
                  }
                  ariaLabel={`Candidate scope: ${scopeLabel}`}
                />
              )}
            </div>
            <strong>{tabLabels[activeTab]}</strong>
            <div className="header-actions ds-bar__group">
              <div className={`status-pill ds-pill status-${statusMessage ? "visible" : "idle"}`}>
                <span className="ds-pill__icon" aria-hidden="true">
                  {isWorking ? <Loader2 className="spin" /> : <Sparkles />}
                </span>
                <span>{statusMessage || "Ready"}</span>
              </div>
            </div>
          </header>

          <div className="content-scroll-frame" data-ds-scrollbar>
            <div className="content-scroll-body" data-ds-scrollbar-viewport>
          {activeTab === "search" && isAdmin && <section className="command-bar ds-bar" aria-label="Workspace actions">
            <label className="global-search ds-control-shell">
              <Search size={16} />
              <input
                className="ds-field__control"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onFocus={() => setActiveTab("search")}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    setActiveTab("search");
                    void handleSearch();
                  }
                }}
                placeholder={isAuthenticated ? "Search candidates, roles, skills..." : "Sign in to search saved candidates..."}
              />
            </label>
            <SelectMenu
              id="toolbar-candidate-scope-menu"
              value={searchJobPostingId}
              options={candidateScopeOptions}
              onChange={(nextValue) => {
                setActiveTab("search");
                handleCandidateScopeChange(nextValue);
              }}
              className="toolbar-scope-menu"
              triggerClassName="toolbar-button ds-context-trigger"
              triggerContent={<ListFilter size={16} />}
              ariaLabel={`Filter by candidate scope: ${scopeLabel}`}
            />
            <button
              className={`toolbar-button ds-context-trigger ${searchViewMode === "grid" ? "active" : ""}`}
              type="button"
              aria-label="Grid view"
              aria-pressed={searchViewMode === "grid"}
              onClick={() => setSearchViewMode("grid")}
            >
              <Grid2X2 size={16} />
            </button>
            <button
              className={`toolbar-button ds-context-trigger ${searchViewMode === "list" ? "active" : ""}`}
              type="button"
              aria-label="List view"
              aria-pressed={searchViewMode === "list"}
              onClick={() => setSearchViewMode("list")}
            >
              <List size={16} />
            </button>
            <button
              className="new-button ds-button ds-button--primary"
              type="button"
              onClick={() => {
                setActiveTab("search");
                void handleSearch();
              }}
            >
              <span>Search Candidates</span>
              <ChevronRight size={16} />
            </button>
          </section>}

          {activeTab === "intake" && !activeIntakeJob && isAuthenticated && (
            <section className="ds-jobs-view" aria-labelledby="open-jobs-heading">
              <div className="ds-jobs">
                <div className="ds-jobs__browse is-visible">
                  <header className="ds-jobs__page-header">
                    <span className="ds-jobs__eyebrow">Careers</span>
                    <h1 className="ds-jobs__heading" id="open-jobs-heading">Open positions</h1>
                    <p className="ds-jobs__lede">
                      Explore current opportunities, review the role, and apply with your resume.
                    </p>
                  </header>

                  <div className="ds-jobs__list" aria-live="polite">
                    {jobsStatus === "working" && (
                      <div className="atlas-jobs-state">
                        <InlineLoader label="Loading open positions" detail="Finding the latest available roles." />
                      </div>
                    )}

                    {jobsStatus === "error" && (
                      <div className="atlas-jobs-state" role="alert">
                        <AlertCircle aria-hidden="true" />
                        <div>
                          <strong>Open positions could not be loaded</strong>
                          <span>{currentActivity?.message || "Try again shortly."}</span>
                        </div>
                      </div>
                    )}

                    {jobsStatus === "done" && openJobs.length === 0 && (
                      <div className="atlas-jobs-state">
                        <BriefcaseBusiness aria-hidden="true" />
                        <div>
                          <strong>No open positions</strong>
                          <span>There are no roles accepting applications right now.</span>
                        </div>
                      </div>
                    )}

                    {openJobs.map((job) => {
                      const expanded = expandedJobId === job.id;
                      const detailsId = `job-details-${job.id}`;

                      return (
                        <article className={`ds-job ${expanded ? "is-expanded" : ""}`} data-job key={job.id}>
                          <div className="ds-job__row">
                            <button
                              className="ds-job__summary"
                              type="button"
                              data-job-toggle
                              aria-expanded={expanded}
                              aria-controls={detailsId}
                              onClick={() => setExpandedJobId(expanded ? null : job.id)}
                            >
                              <span className="ds-job__primary">
                                <strong className="ds-job__title">{job.title}</strong>
                                <span className="ds-job__team">Applications open</span>
                              </span>
                              <span className="ds-job__summary-copy">
                                {summarizeMarkdown(job.shortDescription) || "View the role and apply with your resume."}
                              </span>
                              <span className="ds-job__chevron" aria-hidden="true" />
                            </button>
                            <button
                              className="ds-job__apply-pill ds-pill"
                              type="button"
                              data-job-apply
                              aria-label={`Easy Apply for ${job.title}`}
                              onClick={() => startEasyApply(job)}
                            >
                              <span className="ds-pill__icon" aria-hidden="true"><ChevronRight /></span>
                              <span>Easy Apply</span>
                            </button>
                          </div>

                          <div className="ds-job__details" id={detailsId} aria-hidden={!expanded}>
                            <div className="ds-job__details-inner">
                              <div className="ds-job__expanded-copy">
                                <h2>About this role</h2>
                                <MarkdownContent>
                                  {job.shortDescription || "Full role details are available during the application process."}
                                </MarkdownContent>
                              </div>
                              <dl className="ds-job__meta-grid">
                                <div><dt>Status</dt><dd>Open</dd></div>
                                <div><dt>Posted</dt><dd>{formatJobDate(job.createdAt)}</dd></div>
                                <div><dt>Work location</dt><dd>{formatJobOption(job.workArrangement)}</dd></div>
                                <div><dt>Employment</dt><dd>{formatJobOption(job.employmentType)}</dd></div>
                              </dl>
                              <div className="ds-job__details-action">
                                <button
                                  className="ds-job__apply-pill ds-pill"
                                  type="button"
                                  data-job-apply
                                  tabIndex={expanded ? 0 : -1}
                                  onClick={() => startEasyApply(job)}
                                >
                                  <span className="ds-pill__icon" aria-hidden="true"><ChevronRight /></span>
                                  <span>Easy Apply</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeTab === "intake" && activeIntakeJob && (
            <section className="ds-jobs-view" aria-labelledby="easy-apply-heading">
              <div className="ds-jobs">
                <div className="ds-jobs__application is-visible">
                  {isAuthenticated && (
                    <button className="ds-jobs__back ds-button" type="button" data-jobs-back onClick={returnToOpenJobs}>
                      <ChevronLeft aria-hidden="true" />
                      <span>Back to open positions</span>
                    </button>
                  )}

                  <header className="ds-jobs__application-header">
                    <span className="ds-jobs__eyebrow">Easy Apply</span>
                    <h1 className="ds-jobs__heading" id="easy-apply-heading">{activeIntakeJob.title}</h1>
                    <p className="ds-jobs__lede">Review the opportunity and continue with your resume.</p>
                  </header>

                  <div className="ds-jobs__application-grid">
                    <article className="ds-jobs__selected-job">
                      <div className="ds-jobs__selected-description">
                        <h2>About this role</h2>
                        <MarkdownContent>
                          {activeIntakeJob.shortDescription ||
                            "Full role details are available from the original job posting."}
                        </MarkdownContent>
                      </div>

                      <dl className="ds-job__meta-grid">
                        <div><dt>Status</dt><dd>Open</dd></div>
                        <div><dt>Posted</dt><dd>{formatJobDate(activeIntakeJob.createdAt)}</dd></div>
                        <div><dt>Work location</dt><dd>{formatJobOption(activeIntakeJob.workArrangement)}</dd></div>
                        <div><dt>Employment</dt><dd>{formatJobOption(activeIntakeJob.employmentType)}</dd></div>
                      </dl>

                      {activeIntakeJob.externalPostUrl && (
                        <a
                          className="atlas-job-post-link ds-button"
                          href={activeIntakeJob.externalPostUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink aria-hidden="true" />
                          <span>View original posting</span>
                        </a>
                      )}
                    </article>

                    <div className="ds-jobs__upload-column">
                <section
                  className={`ds-upload ds-jobs__upload atlas-easy-apply-upload ${uploadFile ? "has-file" : ""} ${
                    extractStatus === "working" ? "is-uploading" : ""
                  }`}
                  aria-labelledby="atlas-upload-title"
                  data-ds-upload
                  data-upload-state={extractStatus === "working" ? "uploading" : uploadFile ? "selected" : "idle"}
                  data-submit-label="Continue with resume"
                  data-uploading-label="Reading resume..."
                  data-success-label="Resume ready"
                  ref={uploadRootRef}
                >
                  <h2 className="ds-upload__title" id="atlas-upload-title">Apply with your resume</h2>
                  <p className="ds-upload__description">
                    Add the resume you want to use for {activeIntakeJob.title}.
                  </p>

                  <button
                    className="ds-upload__dropzone"
                    type="button"
                    aria-label="Choose resume file"
                    data-ds-upload-dropzone
                  >
                    <span className="ds-upload__browse">Browse Files</span>
                    <span className="ds-upload__prompt">Click to upload <span>or drag and drop</span></span>
                    <span className="ds-upload__help">PDF, DOCX, TXT, or Markdown (max. 8 MB)</span>
                  </button>
                  <input
                    className="ds-upload__input"
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
                    data-ds-upload-input
                  />

                  <div className="ds-upload__file-panel" aria-live="polite">
                    <div className="ds-upload__file-row">
                      <span className="ds-upload__file-icon" aria-hidden="true">
                        <FileText />
                      </span>
                      <span className="ds-upload__file-copy">
                        <strong className="ds-upload__file-name" data-ds-upload-name>
                          {uploadFile?.name || "No file selected"}
                        </strong>
                        <small className="ds-upload__file-size" data-ds-upload-size>
                          {extractStatus === "working"
                            ? "Extracting candidate profile..."
                            : uploadFile
                              ? formatBytes(uploadFile.size)
                              : "0 MB"}
                        </small>
                        <span className="ds-upload__progress" aria-hidden="true">
                          <span className="atlas-extraction-progress" data-ds-upload-progress></span>
                        </span>
                      </span>
                      <button
                        className="ds-upload__remove"
                        type="button"
                        aria-label="Remove selected file"
                        data-ds-upload-remove
                        disabled={extractStatus === "working"}
                      >
                        <X aria-hidden="true" />
                      </button>
                    </div>
                    <div className="ds-upload__actions">
                      <button
                        className="ds-upload__cancel"
                        type="button"
                        data-ds-upload-cancel
                        disabled={extractStatus === "working"}
                      >
                        Cancel
                      </button>
                      <button
                        className="ds-upload__submit"
                        type="button"
                        data-ds-upload-submit
                        disabled={extractStatus === "working" || !uploadFile || (requiresCaptcha && !intakeVerified)}
                      >
                        {extractStatus === "working" ? "Reading resume..." : "Continue with resume"}
                      </button>
                    </div>
                  </div>
                </section>

                      {extractStatus === "error" && currentActivity && (
                        <div className="atlas-easy-apply-error ds-notice ds-notice--danger" role="alert">
                          <AlertCircle aria-hidden="true" />
                          <div>
                            <strong>We could not continue with this resume</strong>
                            <span>{currentActivity.message}</span>
                          </div>
                        </div>
                      )}

                      <p className="ds-jobs__privacy-note">
                        Your resume stays linked to this position throughout the review process.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeTab === "review" && !canReviewApplication && (
            <section className="review-required-state">
              <div className="panel ds-panel">
                <BriefcaseBusiness aria-hidden="true" />
                <h2>Submit a job application first</h2>
                <p>Choose an open position and upload your resume before reviewing your application profile.</p>
                <button className="ds-button ds-button--primary" type="button" onClick={() => setActiveTab("intake")}>
                  <span>Browse open jobs</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </section>
          )}

          {activeTab === "review" && canReviewApplication && (
            <section className="review-layout">
              <div className="panel review-panel ds-panel">
                <div className="panel-heading sticky-panel-heading ds-panel__header">
                  <div>
                    <span className="eyebrow ds-eyebrow">Step 2</span>
                    <h2>Review profile</h2>
                  </div>
                  <button
                    className="save-action ds-button ds-button--primary"
                    onClick={handleSave}
                    disabled={saveStatus === "working" || !profile.fullName || (requiresCaptcha && !intakeVerified)}
                  >
                    {saveStatus === "working" ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                    <span>{saveStatus === "working" ? "Saving" : "Confirm profile"}</span>
                  </button>
                </div>

                {saveStatus === "working" && (
                  <InlineLoader
                    label="Saving profile"
                    detail="Uploading the resume, generating an embedding, and writing Supabase data."
                  />
                )}

                {activeIntakeJob && (
                  <div className="job-context-banner compact ds-detail-card">
                    <BriefcaseBusiness size={16} />
                    <div>
                      <span className="eyebrow ds-eyebrow">Linked job</span>
                      <strong>{activeIntakeJob.title}</strong>
                    </div>
                  </div>
                )}

                <div className="form-grid">
                  {enabled("fullName") && (
                    <TextField
                      label="Full name"
                      value={profile.fullName}
                      onChange={(value) => setProfile(updateProfile(profile, "fullName", value))}
                      placeholder="Candidate name"
                    />
                  )}
                  {enabled("currentTitle") && (
                    <TextField
                      label="Current title"
                      value={profile.currentTitle}
                      onChange={(value) => setProfile(updateProfile(profile, "currentTitle", value))}
                      placeholder="Operations Director"
                    />
                  )}
                  {enabled("email") && (
                    <TextField
                      label="Email"
                      value={profile.email}
                      onChange={(value) => setProfile(updateProfile(profile, "email", value))}
                      placeholder="candidate@email.com"
                      type="email"
                    />
                  )}
                  {enabled("phone") && (
                    <TextField
                      label="Phone"
                      value={profile.phone}
                      onChange={(value) => setProfile(updateProfile(profile, "phone", value))}
                      placeholder="+1..."
                    />
                  )}
                  {enabled("location") && (
                    <TextField
                      label="Location"
                      value={profile.location}
                      onChange={(value) => setProfile(updateProfile(profile, "location", value))}
                      placeholder="Kingston, Jamaica"
                    />
                  )}
                  {enabled("seniority") && (
                    <label className="field ds-field">
                      <span className="ds-field__label">Seniority</span>
                      <select
                        className="ds-field__control"
                        value={profile.seniority}
                        onChange={(event) =>
                          setProfile(updateProfile(profile, "seniority", event.target.value as CandidateProfile["seniority"]))
                        }
                      >
                        {SENIORITY_OPTIONS.map((option) => (
                          <option key={option}>{option}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {enabled("yearsExperience") && (
                    <TextField
                      label="Years experience"
                      value={profile.yearsExperience === null ? "" : String(profile.yearsExperience)}
                      onChange={(value) =>
                        setProfile(updateProfile(profile, "yearsExperience", value ? Number(value) : null))
                      }
                      placeholder="12"
                      type="number"
                    />
                  )}
                  {enabled("headline") && (
                    <TextField
                      label="Headline"
                      value={profile.headline}
                      onChange={(value) => setProfile(updateProfile(profile, "headline", value))}
                      placeholder="Senior operator with regional leadership experience"
                    />
                  )}
                  {enabled("desiredRoles") && (
                    <ListField
                      label="Desired roles"
                      value={profile.desiredRoles}
                      onChange={(value) => setProfile(updateProfile(profile, "desiredRoles", value))}
                      placeholder="COO, General Manager"
                    />
                  )}
                  {enabled("industries") && (
                    <ListField
                      label="Industries"
                      value={profile.industries}
                      onChange={(value) => setProfile(updateProfile(profile, "industries", value))}
                      placeholder="Logistics, Hospitality"
                    />
                  )}
                  {enabled("managementScope.functions") && (
                    <ListField
                      label="Managed functions"
                      value={profile.managementScope.functions}
                      onChange={(value) =>
                        setProfile({
                          ...profile,
                          managementScope: { ...profile.managementScope, functions: value }
                        })
                      }
                      placeholder="Operations, Finance, Sales"
                    />
                  )}
                  {enabled("managementScope.regions") && (
                    <ListField
                      label="Regions"
                      value={profile.managementScope.regions}
                      onChange={(value) =>
                        setProfile({
                          ...profile,
                          managementScope: { ...profile.managementScope, regions: value }
                        })
                      }
                      placeholder="Caribbean, North America"
                    />
                  )}
                  {enabled("managementScope.peopleManaged") && (
                    <TextField
                      label="People managed"
                      value={profile.managementScope.peopleManaged}
                      onChange={(value) =>
                        setProfile({
                          ...profile,
                          managementScope: { ...profile.managementScope, peopleManaged: value }
                        })
                      }
                      placeholder="45 direct and indirect reports"
                    />
                  )}
                  {enabled("managementScope.budget") && (
                    <TextField
                      label="Budget scope"
                      value={profile.managementScope.budget}
                      onChange={(value) =>
                        setProfile({
                          ...profile,
                          managementScope: { ...profile.managementScope, budget: value }
                        })
                      }
                      placeholder="$10M P&L"
                    />
                  )}
                  {enabled("summary") && (
                    <TextAreaField
                      label="Candidate summary"
                      value={profile.summary}
                      onChange={(value) => setProfile(updateProfile(profile, "summary", value))}
                      placeholder="Concise profile summary"
                    />
                  )}
                  {enabled("certifications") && (
                    <ListField
                      label="Certifications"
                      value={profile.certifications}
                      onChange={(value) => setProfile(updateProfile(profile, "certifications", value))}
                      placeholder="PMP, SHRM-SCP"
                    />
                  )}
                </div>
              </div>

              {(enabled("skills") || enabled("experience")) && (
                <div className="side-stack">
                  {enabled("skills") && (
                    <div className="panel ds-panel">
                  <div className="panel-heading ds-panel__header">
                    <div>
                      <span className="eyebrow ds-eyebrow">Skills</span>
                      <h2>Evidence tags</h2>
                    </div>
                    <button
                      className="icon-action ds-button ds-button--icon"
                      aria-label="Add skill"
                      onClick={() =>
                        setProfile({
                          ...profile,
                          skills: [...profile.skills, { name: "", category: "Other", evidence: "" }]
                        })
                      }
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <div className="editable-list">
                    {profile.skills.length === 0 && <EmptyState title="No skills yet" body="Add core skills before saving." />}
                    {profile.skills.map((skill, index) => (
                      <div className="editable-row" key={`${skill.name}-${index}`}>
                        <input
                          className="ds-field__control"
                          value={skill.name}
                          onChange={(event) => updateSkill(index, { ...skill, name: event.target.value })}
                          placeholder="Skill"
                        />
                        <input
                          className="ds-field__control"
                          value={skill.category}
                          onChange={(event) => updateSkill(index, { ...skill, category: event.target.value })}
                          placeholder="Category"
                        />
                        <textarea
                          className="ds-field__control"
                          value={skill.evidence}
                          onChange={(event) => updateSkill(index, { ...skill, evidence: event.target.value })}
                          placeholder="Evidence"
                          rows={2}
                        />
                        <button
                          className="icon-action subtle ds-button ds-button--icon ds-button--danger"
                          aria-label="Remove skill"
                          onClick={() =>
                            setProfile({
                              ...profile,
                              skills: profile.skills.filter((_, skillIndex) => skillIndex !== index)
                            })
                          }
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                    </div>
                  )}

                  {enabled("experience") && (
                    <div className="panel ds-panel">
                  <div className="panel-heading ds-panel__header">
                    <div>
                      <span className="eyebrow ds-eyebrow">Experience</span>
                      <h2>Roles</h2>
                    </div>
                    <button
                      className="icon-action ds-button ds-button--icon"
                      aria-label="Add role"
                      onClick={() =>
                        setProfile({
                          ...profile,
                          experience: [
                            ...profile.experience,
                            { company: "", title: "", startDate: "", endDate: "", summary: "", highlights: [] }
                          ]
                        })
                      }
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <div className="editable-list">
                    {profile.experience.length === 0 && <EmptyState title="No roles yet" body="Add recent experience." />}
                    {profile.experience.map((role, index) => (
                      <div className="editable-row" key={`${role.company}-${index}`}>
                        <input
                          className="ds-field__control"
                          value={role.title}
                          onChange={(event) => updateExperience(index, { ...role, title: event.target.value })}
                          placeholder="Title"
                        />
                        <input
                          className="ds-field__control"
                          value={role.company}
                          onChange={(event) => updateExperience(index, { ...role, company: event.target.value })}
                          placeholder="Company"
                        />
                        <textarea
                          className="ds-field__control"
                          value={role.summary}
                          onChange={(event) => updateExperience(index, { ...role, summary: event.target.value })}
                          placeholder="Role summary"
                          rows={3}
                        />
                        <input
                          className="ds-field__control"
                          value={joinListInput(role.highlights)}
                          onChange={(event) =>
                            updateExperience(index, { ...role, highlights: splitListInput(event.target.value) })
                          }
                          placeholder="Highlights"
                        />
                      </div>
                    ))}
                  </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {activeTab === "search" && isAuthenticated && isAdmin && (
            <section className="search-layout">
              <div className="panel search-panel ds-panel">
                <div className="panel-heading ds-panel__header">
                  <div>
                    <span className="eyebrow ds-eyebrow">Step 3</span>
                    <h2>Semantic search</h2>
                  </div>
                  <Command size={20} />
                </div>

                <div className={`result-stack result-stack--${searchViewMode}`}>
                  {savedCandidate && (
                    <div className="saved-banner ds-notice ds-notice--success">
                      <Check size={16} />
                      <span>{savedCandidate.full_name} was saved and is ready for search.</span>
                    </div>
                  )}

                  {searchStatus === "working" && (
                    <InlineLoader
                      label="Searching vectors"
                      detail="Embedding the query and matching candidate records in Supabase."
                    />
                  )}

                  {searchStatus !== "working" && searchResults.length === 0 && (
                    <EmptyState title="No search results yet" body="Run a natural-language search after candidates are saved." />
                  )}

                  {searchResults.map((candidate) => (
                    <button
                      className={`candidate-result ds-list-row ${selectedCandidate?.id === candidate.id ? "selected is-active" : ""}`}
                      key={candidate.id}
                      type="button"
                      onClick={() => setSelectedCandidate(candidate)}
                    >
                      <div className="avatar">{candidate.full_name.slice(0, 1).toUpperCase()}</div>
                      <div className="candidate-body">
                        <div className="candidate-title-row">
                          <div>
                            <h3>{candidate.full_name}</h3>
                            <span>{candidate.headline || candidate.current_title || "Candidate profile"}</span>
                          </div>
                          {typeof candidate.similarity === "number" && (
                            <strong>{Math.round(candidate.similarity * 100)}%</strong>
                          )}
                        </div>
                        <div className="chip-row">
                          {candidate.seniority && <span className="ds-pill">{candidate.seniority}</span>}
                          {candidate.years_experience !== null && candidate.years_experience !== undefined && (
                            <span className="ds-pill">{candidate.years_experience} yrs</span>
                          )}
                          {candidate.location && <span className="ds-pill">{candidate.location}</span>}
                          {candidate.job_title && <span className="ds-pill">{candidate.job_title}</span>}
                          {candidate.industries?.slice(0, 3).map((industry) => <span className="ds-pill" key={industry}>{industry}</span>)}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel insight-panel ds-panel">
                {selectedCandidate ? (
                  <CandidateDetailPanel
                    candidate={selectedCandidate}
                    resumeStatus={resumeUrlStatus}
                    onClose={() => setSelectedCandidate(null)}
                    onOpenResume={() => {
                      void handleResumeLink(selectedCandidate, "open");
                    }}
                    onDownloadResume={() => {
                      void handleResumeLink(selectedCandidate, "download");
                    }}
                  />
                ) : (
                  <>
                    <div className="metric-row">
                      <BriefcaseBusiness size={16} />
                      <div>
                        <strong>{profile.currentTitle || "Current title"}</strong>
                        <span>Latest reviewed role</span>
                      </div>
                    </div>
                    <div className="metric-row">
                      <UsersRound size={16} />
                      <div>
                        <strong>{profile.managementScope.peopleManaged || "Scope pending"}</strong>
                        <span>Management footprint</span>
                      </div>
                    </div>
                    <div className="metric-row">
                      <Sparkles size={16} />
                      <div>
                        <strong>{profile.skills.length} skills</strong>
                        <span>Indexed profile signals</span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {activeTab === "admin" && isAuthenticated && !isAdmin && <AdminGate onBack={() => setActiveTab("intake")} />}

          {activeTab === "search" && isAuthenticated && !isAdmin && <AdminGate onBack={() => setActiveTab("intake")} />}

          {activeTab === "system" && isAuthenticated && !isAdmin && <AdminGate onBack={() => setActiveTab("intake")} />}

          {activeTab === "system" && isAdmin && (
            <div className="system-layout">
              <SystemWorkspace view={systemView} />
            </div>
          )}

          {activeTab === "content" && (
            <div className="content-page-layout">
              <ContentWorkspace view={contentView} />
            </div>
          )}

          {activeTab === "admin" && isAdmin && (
            <section className="admin-layout">
              <div className="panel admin-panel ds-panel">
                <div className="panel-heading ds-panel__header">
                  <div>
                    <span className="eyebrow ds-eyebrow">Admin</span>
                    <h2>{adminView === "pipeline" ? "Pipeline dashboard" : adminView === "workers" ? "Worker controls" : adminView === "cli" ? "CLI download & guide" : adminView === "bigparser" ? "BigParser Test" : adminView === "bulk" ? "Bulk Import" : adminView === "content" ? "Help content" : "Recruiting setup"}</h2>
                  </div>
                  {adminView === "pipeline" ? <Activity size={20} /> : adminView === "workers" ? <SlidersHorizontal size={20} /> : adminView === "cli" ? <Terminal size={20} /> : adminView === "bigparser" ? <Database size={20} /> : adminView === "bulk" ? <UploadCloud size={20} /> : adminView === "content" ? <FileText size={20} /> : <Settings size={20} />}
                </div>

                {adminView === "pipeline" && <div className="admin-section ds-panel__section"><BulkPipelineDashboard /></div>}
                {adminView === "workers" && <div className="admin-section ds-panel__section"><BulkPipelineControls /></div>}
                {adminView === "cli" && <div className="admin-section ds-panel__section"><BulkCliGuide /></div>}
                {adminView === "bulk" && <BulkImportPanel jobs={jobs} />}
                {adminView === "content" && <div className="admin-section ds-panel__section"><ContentManager /></div>}

                {adminView === "setup" && (
                  <>
                    <div className="admin-section ds-panel__section">
                      <div className="section-heading ds-section-heading">
                        <div>
                          <span className="eyebrow ds-eyebrow">Job postings</span>
                          <h3>Application links</h3>
                        </div>
                        <button className="secondary-action ds-button" type="button" onClick={handleNewJob}>
                          <Plus size={16} />
                          <span>New job</span>
                        </button>
                      </div>

                      <div className="job-admin-grid">
                        <div className="job-form">
                          <TextField
                            label="Job title"
                            value={jobForm.title}
                            onChange={(value) => setJobForm((current) => ({ ...current, title: value }))}
                            placeholder="Senior Operations Manager"
                          />
                          <MarkdownEditor
                            label="Job description"
                            value={jobForm.shortDescription}
                            onChange={(value) => setJobForm((current) => ({ ...current, shortDescription: value }))}
                            placeholder={"Describe the opportunity and what makes it compelling.\n\n## What you'll bring\n\n- Add the key qualifications"}
                          />
                          <label className="field ds-field">
                            <span className="ds-field__label">Work location</span>
                            <select
                              className="ds-field__control"
                              value={jobForm.workArrangement}
                              onChange={(event) =>
                                setJobForm((current) => ({
                                  ...current,
                                  workArrangement: event.target.value as JobWorkArrangement | ""
                                }))
                              }
                            >
                              <option value="">Not specified</option>
                              {JOB_WORK_ARRANGEMENTS.map((arrangement) => (
                                <option key={arrangement} value={arrangement}>{formatJobOption(arrangement)}</option>
                              ))}
                            </select>
                          </label>
                          <label className="field ds-field">
                            <span className="ds-field__label">Employment type</span>
                            <select
                              className="ds-field__control"
                              value={jobForm.employmentType}
                              onChange={(event) =>
                                setJobForm((current) => ({
                                  ...current,
                                  employmentType: event.target.value as JobEmploymentType | ""
                                }))
                              }
                            >
                              <option value="">Not specified</option>
                              {JOB_EMPLOYMENT_TYPES.map((employmentType) => (
                                <option key={employmentType} value={employmentType}>{formatJobOption(employmentType)}</option>
                              ))}
                            </select>
                          </label>
                          <TextField
                            label="LinkedIn or social post URL"
                            value={jobForm.externalPostUrl}
                            onChange={(value) => setJobForm((current) => ({ ...current, externalPostUrl: value }))}
                            placeholder="https://www.linkedin.com/posts/..."
                          />
                          <div className="field ds-field">
                            <span className="ds-field__label">Visibility</span>
                            <label className="pipeline-stage-toggle">
                              <span>
                                <strong>Internal use only</strong>
                                <small>Only administrators can view or submit resumes to this job.</small>
                              </span>
                              <span className="ds-toggle">
                                <input
                                  type="checkbox"
                                  checked={jobForm.isInternal}
                                  onChange={(event) =>
                                    setJobForm((current) => ({ ...current, isInternal: event.target.checked }))
                                  }
                                />
                                <span className="ds-toggle__track" />
                              </span>
                            </label>
                          </div>
                          <label className="field ds-field">
                            <span className="ds-field__label">Status</span>
                            <select
                              className="ds-field__control"
                              value={jobForm.status}
                              onChange={(event) =>
                                setJobForm((current) => ({
                                  ...current,
                                  status: event.target.value as JobPostingStatus
                                }))
                              }
                            >
                              {JOB_POSTING_STATUSES.map((status) => (
                                <option key={status} value={status}>
                                  {status}
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="job-form-actions">
                            <button className="save-action ds-button ds-button--primary" type="button" onClick={handleJobSave} disabled={jobsStatus === "working"}>
                              {jobsStatus === "working" ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                              <span>{editingJobId ? "Update job" : "Create job"}</span>
                            </button>
                            {editingJobId && (
                              <button
                                className="secondary-action ds-button"
                                type="button"
                                onClick={() => {
                                  const job = jobs.find((item) => item.id === editingJobId);
                                  if (job) void handleCopyIntakeLink(job);
                                }}
                              >
                                <Copy size={16} />
                                <span>Copy link</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="job-list" aria-label="Saved job postings">
                          {jobsStatus === "working" && (
                            <InlineLoader label="Syncing jobs" detail="Reading or saving job posting records." />
                          )}
                          {jobsStatus !== "working" && jobs.length === 0 && (
                            <EmptyState title="No jobs yet" body="Create a posting to generate an application link." />
                          )}
                          {jobs.map((job) => (
                            <button
                              className={`job-row ds-list-row ${editingJobId === job.id ? "active is-active" : ""}`}
                              key={job.id}
                              type="button"
                              onClick={() => hydrateJobForm(job)}
                            >
                              <div>
                                <strong>{job.title}</strong>
                                <span>{summarizeMarkdown(job.shortDescription) || "No description stored."}</span>
                              </div>
                              <span>
                                {job.isInternal && (
                                  <em className="ds-pill job-pill-internal">
                                    <span className="ds-pill__icon" aria-hidden="true"><ShieldCheck /></span>
                                    <span>Internal</span>
                                  </em>
                                )}
                                <em className={`ds-pill job-pill-status is-${job.status}`}>
                                  <span className="ds-pill__icon" aria-hidden="true"><Circle /></span>
                                  <span>{job.status}</span>
                                </em>
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="section-heading extraction-heading ds-section-heading">
                      <div>
                        <span className="eyebrow ds-eyebrow">Extraction fields</span>
                        <h3>Review profile controls</h3>
                      </div>
                      <button
                        className="save-action ds-button ds-button--primary"
                        onClick={handleFieldConfigSave}
                        disabled={configStatus === "working"}
                      >
                        {configStatus === "working" ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                        <span>{configStatus === "working" ? "Saving" : "Save fields"}</span>
                      </button>
                    </div>

                    <div className="admin-summary-row">
                      <div>
                        <strong>{activeFieldCount}</strong>
                        <span>enabled fields</span>
                      </div>
                      <div>
                        <strong>{fieldConfig.filter((field) => field.required).length}</strong>
                        <span>required fields</span>
                      </div>
                      <div>
                        <strong>{configStatus === "error" ? "Local" : "Supabase"}</strong>
                        <span>settings source</span>
                      </div>
                    </div>

                    {configStatus === "working" && (
                      <InlineLoader
                        label="Syncing field settings"
                        detail="Reading or saving the extraction field configuration."
                      />
                    )}

                    <div className="field-config-table ds-data-table">
                      <div className="field-config-header ds-data-table__header">
                        <span>Field</span>
                        <span>Group</span>
                        <span>Enabled</span>
                        <span>Required</span>
                      </div>

                      {fieldConfig.map((field) => (
                        <div className="field-config-row ds-data-table__row" key={field.fieldKey}>
                          <div className="field-config-name">
                            <strong>{field.label}</strong>
                            <span>{field.helperText}</span>
                          </div>
                          <span className="field-config-group">{field.groupName}</span>
                          <label className="switch-control ds-toggle">
                            <input
                              type="checkbox"
                              checked={field.enabled}
                              aria-label={`${field.label} enabled`}
                              onChange={() => toggleFieldConfig(field.fieldKey, "enabled")}
                            />
                            <span className="ds-toggle__track" />
                          </label>
                          <label className="switch-control ds-toggle">
                            <input
                              type="checkbox"
                              checked={field.required}
                              disabled={!field.enabled}
                              aria-label={`${field.label} required`}
                              onChange={() => toggleFieldConfig(field.fieldKey, "required")}
                            />
                            <span className="ds-toggle__track" />
                          </label>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {adminView === "bigparser" && (
                  <div className="bigparser-workspace">
                    <div className="admin-section ds-panel__section">
                      <div className="section-heading ds-section-heading">
                        <div>
                          <span className="eyebrow ds-eyebrow">BigParser grid</span>
                          <h3>Test table</h3>
                        </div>
                        <div className="job-form-actions">
                          <button
                            className="secondary-action ds-button"
                            type="button"
                            onClick={handleBigParserRefresh}
                            disabled={bigParserStatus === "working"}
                          >
                            {bigParserStatus === "working" ? <Loader2 className="spin" size={16} /> : <List size={16} />}
                            <span>Refresh</span>
                          </button>
                          <button
                            className="save-action ds-button ds-button--primary"
                            type="button"
                            onClick={handleBigParserSetup}
                            disabled={bigParserStatus === "working"}
                          >
                            {bigParserStatus === "working" ? <Loader2 className="spin" size={16} /> : <Grid2X2 size={16} />}
                            <span>Setup columns</span>
                          </button>
                        </div>
                      </div>

                      <div className="admin-summary-row bigparser-summary-row">
                        <div>
                          <strong>{bigParserDataDictionary.filter((column) => column.tracked).length}</strong>
                          <span>tracked columns</span>
                        </div>
                        <div>
                          <strong>{bigParserBlankColumnCount}</strong>
                          <span>blank columns</span>
                        </div>
                        <div>
                          <strong>{bigParserMissingColumns.length}</strong>
                          <span>missing defaults</span>
                        </div>
                        <div>
                          <strong>{bigParserRows.length}</strong>
                          <span>loaded rows</span>
                        </div>
                      </div>

                      {bigParserMissingColumns.length > 0 && (
                        <div className="bigparser-chip-list" aria-label="Missing BigParser columns">
                          {bigParserMissingColumns.map((column) => (
                            <span className="ds-pill" key={column}>{column}</span>
                          ))}
                        </div>
                      )}

                      {bigParserStatus === "working" && (
                        <InlineLoader label="Syncing BigParser" detail="Calling the Vercel API function for the test grid." />
                      )}
                    </div>

                    <div className="admin-section ds-panel__section">
                      <div className="section-heading ds-section-heading">
                        <div>
                          <span className="eyebrow ds-eyebrow">Data dictionary</span>
                          <h3>Column library</h3>
                        </div>
                        <button
                          className="save-action ds-button ds-button--primary"
                          type="button"
                          onClick={handleBigParserColumnCreate}
                          disabled={bigParserStatus === "working"}
                        >
                          {bigParserStatus === "working" ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
                          <span>Add column</span>
                        </button>
                      </div>

                      <div className="bigparser-column-create">
                        <TextField
                          label="New column"
                          value={bigParserNewColumn.name}
                          onChange={(value) => setBigParserNewColumn((current) => ({ ...current, name: value }))}
                          placeholder="Screening status"
                        />
                        <TextField
                          label="Description"
                          value={bigParserNewColumn.description}
                          onChange={(value) => setBigParserNewColumn((current) => ({ ...current, description: value }))}
                          placeholder="Current recruiting workflow status."
                        />
                      </div>

                      {bigParserEditableColumns.length > 0 ? (
                        <div className="bigparser-column-editor" aria-label="BigParser selected column editor">
                          <label className="field ds-field">
                            <span className="ds-field__label">Column to edit</span>
                            <select
                              className="ds-field__control"
                              value={selectedBigParserColumn ? getBigParserColumnKey(selectedBigParserColumn) : ""}
                              onChange={(event) => setBigParserSelectedColumnKey(event.target.value)}
                            >
                              {bigParserEditableColumns.map((column) => (
                                <option key={getBigParserColumnKey(column)} value={getBigParserColumnKey(column)}>
                                  {formatBigParserColumnOption(column)}
                                </option>
                              ))}
                            </select>
                          </label>

                          <TextField
                            label="Column name"
                            value={bigParserColumnDraft.name}
                            onChange={(value) => setBigParserColumnDraft((current) => ({ ...current, name: value }))}
                            placeholder="Candidate status"
                          />

                          <div className="bigparser-column-meta" aria-label="Selected BigParser column details">
                            <span>
                              <strong>ID</strong>
                              <code>{selectedBigParserColumn?.id ?? "-"}</code>
                            </span>
                            <span>
                              <strong>Index</strong>
                              <code>{selectedBigParserColumn ? selectedBigParserColumn.position + 1 : "-"}</code>
                            </span>
                            <span>
                              <strong>Status</strong>
                              <code>{selectedBigParserColumn?.tracked ? "Tracked" : "Blank"}</code>
                            </span>
                          </div>

                          <button
                            className="save-action ds-button ds-button--primary"
                            type="button"
                            onClick={handleBigParserColumnRename}
                            disabled={bigParserStatus === "working" || !selectedBigParserColumn}
                          >
                            {bigParserStatus === "working" ? <Loader2 className="spin" size={16} /> : <Check size={16} />}
                            <span>Save column</span>
                          </button>
                        </div>
                      ) : (
                        <EmptyState title="No tracked columns" body="Run setup or add a column before editing names." />
                      )}
                    </div>

                    <div className="admin-section ds-panel__section">
                      <div className="section-heading ds-section-heading">
                        <div>
                          <span className="eyebrow ds-eyebrow">Row entry</span>
                          <h3>Add test data</h3>
                        </div>
                        <button
                          className="save-action ds-button ds-button--primary"
                          type="button"
                          onClick={handleBigParserSave}
                          disabled={bigParserStatus === "working"}
                        >
                          {bigParserStatus === "working" ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
                          <span>Add row</span>
                        </button>
                      </div>

                      <div className="bigparser-form-grid">
                        <TextField
                          label="Name"
                          value={bigParserForm.name}
                          onChange={(value) => setBigParserForm((current) => ({ ...current, name: value }))}
                          placeholder="Test Person"
                        />
                        <TextField
                          label="Email"
                          value={bigParserForm.email}
                          onChange={(value) => setBigParserForm((current) => ({ ...current, email: value }))}
                          placeholder="test@example.com"
                          type="email"
                        />
                        <TextField
                          label="Role"
                          value={bigParserForm.role}
                          onChange={(value) => setBigParserForm((current) => ({ ...current, role: value }))}
                          placeholder="Operations lead"
                        />
                        <TextField
                          label="Source"
                          value={bigParserForm.source}
                          onChange={(value) => setBigParserForm((current) => ({ ...current, source: value }))}
                          placeholder="Atlas admin test"
                        />
                        <TextAreaField
                          label="Notes"
                          value={bigParserForm.notes}
                          onChange={(value) => setBigParserForm((current) => ({ ...current, notes: value }))}
                          placeholder="Short test note"
                        />
                      </div>
                    </div>

                    <div className="admin-section ds-panel__section">
                      <div className="section-heading ds-section-heading">
                        <div>
                          <span className="eyebrow ds-eyebrow">Readback</span>
                          <h3>Test rows</h3>
                        </div>
                        {bigParserRefreshedAt && (
                          <span className="bigparser-refreshed">
                            {new Date(bigParserRefreshedAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                              second: "2-digit"
                            })}
                          </span>
                        )}
                      </div>

                      {bigParserStatus !== "working" && bigParserRows.length === 0 && (
                        <EmptyState title="No BigParser rows" body="Add a test row or refresh after setup." />
                      )}

                      {bigParserRows.length > 0 && (
                        <div className="bigparser-table ds-data-table" aria-label="BigParser test rows">
                          <div className="bigparser-table-header ds-data-table__header">
                            <span>{getBigParserColumnName("name", "Name")}</span>
                            <span>{getBigParserColumnName("email", "Email")}</span>
                            <span>{getBigParserColumnName("role", "Role")}</span>
                            <span>{getBigParserColumnName("notes", "Notes")}</span>
                            <span>{getBigParserColumnName("source", "Source")}</span>
                          </div>
                          {bigParserRows.map((row, index) => (
                            <div className="bigparser-table-row ds-data-table__row" key={row.rowId || `${row.name}-${row.email}-${index}`}>
                              <strong>{row.name || "Untitled"}</strong>
                              <span>{row.email || "-"}</span>
                              <span>{row.role || "-"}</span>
                              <span>{row.notes || "-"}</span>
                              <span>{row.source || "-"}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="panel debug-panel ds-panel">
                <div className="panel-heading ds-panel__header">
                  <div>
                    <span className="eyebrow ds-eyebrow">Debug</span>
                    <h2>Activity log</h2>
                  </div>
                  <Command size={20} />
                </div>

                <div className="activity-log">
                  {activityLog.length === 0 && (
                    <EmptyState title="No activity yet" body="Run an extraction, save, search, or admin action to see events." />
                  )}

                  {activityLog.map((event) => (
                    <div
                      className={`activity-row ds-list-row activity-${event.status}`}
                      key={event.id}
                    >
                      <ActivityIcon status={event.status} />
                      <div>
                        <strong>{event.action}</strong>
                        <span>{event.message}</span>
                        {event.detail && <small>{event.detail}</small>}
                      </div>
                      <time>{event.timestamp}</time>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
            </div>
            <span className="ds-scrollbar__track" aria-hidden="true">
              <span className="ds-scrollbar__thumb"></span>
            </span>
          </div>
        </section>
      </section>

      {renderAppFooter(sidebarCollapsed ? "collapsed" : "expanded")}

      {paletteOpen && (
        <div className="ds-modal-overlay is-open atlas-command-overlay" onClick={() => setPaletteOpen(false)}>
          <section
            className="ds-modal atlas-command-palette"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="ds-modal__header">
              <label className="ds-command-search">
                <Search className="ds-command-search__icon" aria-hidden="true" />
                <input
                  className="ds-command-search__input"
                  autoFocus
                  value={paletteQuery}
                  onChange={(event) => {
                    setPaletteQuery(event.target.value);
                    setPaletteIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setPaletteIndex((index) =>
                        filteredPaletteCommands.length ? (index + 1) % filteredPaletteCommands.length : 0
                      );
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setPaletteIndex((index) =>
                        filteredPaletteCommands.length
                          ? (index - 1 + filteredPaletteCommands.length) % filteredPaletteCommands.length
                          : 0
                      );
                    } else if (event.key === "Enter") {
                      const command = filteredPaletteCommands[paletteIndex];
                      if (command) runPaletteCommand(command);
                    }
                  }}
                  placeholder="Type a command..."
                  aria-label="Search commands"
                />
                <kbd className="ds-kbd">Esc</kbd>
              </label>
            </header>
            <div className="ds-modal__body-frame" data-ds-scrollbar>
              <div className="ds-modal__body atlas-command-body" data-ds-scrollbar-viewport>
              {filteredPaletteCommands.length === 0 ? (
                <div className="atlas-command-empty">No matching commands.</div>
              ) : (
                <>
                  <div className="ds-command-heading">Commands</div>
                  <div className="atlas-command-list">
                    {filteredPaletteCommands.map((command, index) => (
                      <button
                        key={command.id}
                        type="button"
                        className={`ds-command-row ${index === paletteIndex ? "is-active" : ""}`}
                        onMouseEnter={() => setPaletteIndex(index)}
                        onClick={() => runPaletteCommand(command)}
                      >
                        <command.icon className="ds-command-row__icon" aria-hidden="true" />
                        <strong className="ds-command-row__prefix">{command.hint}</strong>
                        <span className="ds-command-row__dash" aria-hidden="true"></span>
                        <span className="ds-command-row__description">{command.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              </div>
              <span className="ds-scrollbar__track" aria-hidden="true">
                <span className="ds-scrollbar__thumb"></span>
              </span>
            </div>
            <footer className="ds-modal__footer">
              <kbd className="ds-kbd">Up</kbd>
              <kbd className="ds-kbd">Down</kbd>
              <span>to navigate</span>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}

export default App;
