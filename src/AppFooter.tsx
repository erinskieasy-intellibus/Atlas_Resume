import { BriefcaseBusiness, CircleHelp, Cookie, HeartPulse, Scale, ShieldCheck } from "lucide-react";

interface AppFooterProps {
  isAdmin: boolean;
  onCareers: () => void;
  onContent: (view: "support" | "cookie-policy" | "privacy-policy" | "terms-of-use") => void;
  onSystemStatus: () => void;
}

export function AppFooter({ isAdmin, onCareers, onContent, onSystemStatus }: AppFooterProps) {
  return (
    <footer className="app-footer ds-bar" aria-label="Site footer">
      <span className="app-footer__copyright">© 2026 Atlas Resume</span>
      <nav className="app-footer__links" aria-label="Footer links">
        <button className="ds-bar__link" type="button" onClick={onCareers}>
          <BriefcaseBusiness className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
          <span>Careers</span>
        </button>
        <button className="ds-bar__link" type="button" onClick={() => onContent("support")}>
          <CircleHelp className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
          <span>Support</span>
        </button>
        <button className="ds-bar__link" type="button" onClick={() => onContent("cookie-policy")}>
          <Cookie className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
          <span>Cookie Policy</span>
        </button>
        <button className="ds-bar__link" type="button" onClick={() => onContent("privacy-policy")}>
          <ShieldCheck className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
          <span>Privacy Policy</span>
        </button>
        <button className="ds-bar__link" type="button" onClick={() => onContent("terms-of-use")}>
          <Scale className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
          <span>Terms of Use</span>
        </button>
        {isAdmin && (
          <button className="ds-bar__link" type="button" onClick={onSystemStatus}>
            <HeartPulse className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
            <span>System Status</span>
          </button>
        )}
      </nav>
    </footer>
  );
}
