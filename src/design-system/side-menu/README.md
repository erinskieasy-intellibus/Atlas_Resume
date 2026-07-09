# Aligned Side Menu Design System

This package captures the side panel menu language from the aligned static dashboard. It is meant to be portable: map an app's existing navigation data into these classes and the menu should inherit the same width, rhythm, typography, pinned regions, hover states, and submenu behavior.

## Files

- `side-menu.tokens.css`: source-of-truth design tokens.
- `side-menu.css`: component CSS. It imports the token file.
- `side-menu.behavior.js`: small progressive-enhancement script for expandable submenus.
- `side-menu.example.html`: canonical static markup.

## Layout Rules

- The panel width is `16.25rem`, equivalent to `260px` at a 16px root.
- The top identity area is fixed inside the panel at `58px` tall.
- The middle nav area is the only internally scrolling region.
- The bottom account/settings management area is pinned and does not scroll with the nav.
- If the app has a global bottom bar, set `--ds-side-viewport-footer-offset` to that bar's height. The aligned value is `48px`.

## Menu Rhythm

- Row height: `32px`.
- Row step: `36px`.
- Row gap: `4px`.
- Main row left edge: `32px`.
- Main row right edge: `14px` from the panel edge.
- Icon size: `17px`.
- Icon-to-text gap is expressed as text starting `22px` from the row left edge.
- Submenu text column starts at `54px` from the panel edge.
- Submenu hover band starts at `42px`, with `12px` left padding.

## Typography

- Font family: `"Inter Variable", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
- Menu font size: `14px`.
- Main menu weight: `500`.
- Submenu weight: `500`.
- Divider label weight: `490`.
- Brand/account label remains separate: `13px`, weight `650`.
- Main and submenu text use `scaleX(0.95) scaleY(0.95)`.
- Divider labels use `scaleX(0.95) scaleY(0.9)`.

## States

- Items with no submenu do not get a chevron.
- Items with a submenu use `data-ds-side-toggle`, `aria-expanded`, and `aria-controls`.
- Expanded chevrons point down.
- Collapsed chevrons point right.
- Submenus default to five rows; set `--ds-side-subitem-count` on a submenu for longer or shorter groups.
- Hover, focus, and optional active states use the same rounded rectangle background: `oklch(0.96 0 0)`.
- Active state is opt-in with `.is-active` or `aria-current="page"`. No item is highlighted by default.

## Motion Guardrail

Nothing should appear or disappear abruptly. All state changes should ease through one of these:

- background fade for hover and focus
- chevron rotation for submenu state
- submenu max-height, opacity, and vertical slide for open/close
- natural flow movement so lower menu items glide when a submenu opens or closes

The CSS includes a `prefers-reduced-motion` fallback that keeps the interface accessible while preserving the same end states.

## Minimal Usage

```html
<link rel="stylesheet" href="/design-system/side-menu/side-menu.css">

<aside class="ds-side-panel ds-side-panel--viewport" data-ds-side-menu data-side-menu-theme="aligned">
  <header class="ds-side-header">
    <div class="ds-side-brand-mark" aria-hidden="true"></div>
    <div class="ds-side-brand-name">account@example.com</div>
  </header>

  <nav class="ds-side-nav">
    <div class="ds-side-section-label">Build</div>
    <a class="ds-side-item" href="#">
      <svg class="ds-side-icon" viewBox="0 0 20 20" aria-hidden="true"></svg>
      <span class="ds-side-item-label">Compute</span>
    </a>

    <button class="ds-side-item" type="button" data-ds-side-toggle aria-expanded="true" aria-controls="submenu-id">
      <svg class="ds-side-icon" viewBox="0 0 20 20" aria-hidden="true"></svg>
      <span class="ds-side-item-label">Application security</span>
      <i class="ds-side-chevron" aria-hidden="true"></i>
    </button>
    <div class="ds-side-submenu" id="submenu-id">
      <a class="ds-side-subitem" href="#"><span class="ds-side-subitem-label">Security insights</span></a>
      <a class="ds-side-subitem" href="#"><span class="ds-side-subitem-label">WAF</span></a>
    </div>
  </nav>

  <footer class="ds-side-footer">
    <a class="ds-side-item" href="#">
      <svg class="ds-side-icon" viewBox="0 0 20 20" aria-hidden="true"></svg>
      <span class="ds-side-item-label">Manage account</span>
    </a>
  </footer>
</aside>

<script src="/design-system/side-menu/side-menu.behavior.js"></script>
```

## Porting Checklist

- Replace the app's side panel wrapper with `.ds-side-panel`.
- Put brand/account identity in `.ds-side-header`.
- Put all regular navigation in `.ds-side-nav`.
- Put account, settings, login, logout, or user-management actions in `.ds-side-footer`.
- Add chevrons only to rows with submenus.
- Use `.is-active` or `aria-current="page"` only when a route should be visibly selected.
- Override tokens locally instead of editing component CSS when adapting to another app.
