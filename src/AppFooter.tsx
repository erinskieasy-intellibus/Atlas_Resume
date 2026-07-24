import { Fragment } from "react";
import {
  BriefcaseBusiness,
  CircleHelp,
  Cookie,
  HeartPulse,
  Scale,
  ShieldCheck,
  type LucideIcon
} from "lucide-react";

interface AppFooterProps {
  isAdmin: boolean;
  sidebarState?: "none" | "expanded" | "collapsed";
  onCareers: () => void;
  onContent: (view: "support" | "cookie-policy" | "privacy-policy" | "terms-of-use") => void;
  onSystemStatus: () => void;
}

interface FooterLink {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}

export function AppFooter({
  isAdmin,
  sidebarState = "none",
  onCareers,
  onContent,
  onSystemStatus
}: AppFooterProps) {
  const links: FooterLink[] = [
    { label: "Careers", icon: BriefcaseBusiness, onClick: onCareers },
    { label: "Support", icon: CircleHelp, onClick: () => onContent("support") },
    { label: "Cookie Policy", icon: Cookie, onClick: () => onContent("cookie-policy") },
    { label: "Privacy Policy", icon: ShieldCheck, onClick: () => onContent("privacy-policy") },
    { label: "Terms of Use", icon: Scale, onClick: () => onContent("terms-of-use") }
  ];

  if (isAdmin) {
    links.push({ label: "System Status", icon: HeartPulse, onClick: onSystemStatus });
  }

  return (
    <footer className={`app-footer app-footer--sidebar-${sidebarState} ds-bar`} aria-label="Site footer">
      <span className="app-footer__copyright ds-bar__muted">© 2026 Atlas Resume</span>
      <nav className="app-footer__links ds-bar__group" aria-label="Footer links">
        {links.map(({ label, icon: Icon, onClick }, index) => (
          <Fragment key={label}>
            {index > 0 && <span className="ds-bar__separator" aria-hidden="true" />}
            <button className="ds-bar__link" type="button" onClick={onClick}>
              <Icon className="ds-bar__icon ds-bar__icon--outline" aria-hidden="true" />
              <span>{label}</span>
            </button>
          </Fragment>
        ))}
      </nav>
    </footer>
  );
}
