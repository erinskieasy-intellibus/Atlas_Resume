# Legacy Design-System Compatibility

This file is the backlog for application elements that still use temporary compatibility CSS while the approved design system is being built. It intentionally lives outside `src/design-system` so replacing that package cannot delete this inventory.

The fallback styles live in `src/legacy-design-system` and load before `src/design-system/aligned.css`. Approved design-system rules therefore take precedence when they target the same element.

## Migration Rules

1. Treat every unchecked item below as active application infrastructure.
2. When a new approved component appears in `src/design-system`, report the overlapping legacy classes and affected screens before editing.
3. Migrate one approved component family at a time after alignment.
4. Verify every usage has moved to the approved component before removing fallback CSS.
5. Mark an item complete only when the approved component is wired, production build verification passes, and no legacy selector remains in use.
6. Never delete `src/legacy-design-system` as part of a design-system package refresh.

## Component Backlog

### [ ] Forms And Controls

- Legacy file: `src/legacy-design-system/forms.css`
- Classes: `.ds-field`, `.ds-field--full`, `.ds-field__label`, `.ds-field__hint`, `.ds-field__control`, `.ds-control-shell`
- Current surfaces: resume review fields, job setup form, BigParser controls, global search control
- Approved replacement needs: text input, textarea, native/select fallback, label, hint, validation, disabled state, focus state, and control shell
- Retire when: all field components use approved form primitives and none of these selectors are referenced by the app

### [ ] Panels And Section Surfaces

- Legacy file: `src/legacy-design-system/surfaces.css`
- Classes: `.ds-panel`, `.ds-panel__header`, `.ds-panel__section`, `.ds-section-heading`, `.ds-eyebrow`, `.ds-detail-card`, `.ds-list-row`
- Current surfaces: intake, review, search, admin, job cards, candidate details, pipeline context
- Approved replacement needs: panel shell, header, section divider, detail card, section heading, eyebrow, and selectable list row
- Retire when: every panel and detail surface uses approved package components

### [ ] Notices, Loaders, And Empty States

- Legacy file: `src/legacy-design-system/feedback.css`
- Classes: `.ds-notice`, `.ds-notice--working`, `.ds-notice--success`, `.ds-notice--danger`, `.ds-empty-state`
- Current surfaces: activity state, extraction/save progress, CAPTCHA errors, saved-candidate confirmation, empty results
- Approved replacement needs: neutral, working, success, danger, loading, and empty-state treatments
- Retire when: all feedback states use approved package components and semantic variants

### [ ] Data Tables

- Legacy file: `src/legacy-design-system/data-table.css`
- Classes: `.ds-data-table`, `.ds-data-table__header`, `.ds-data-table__row`, `.ds-data-table__cell`
- Current surfaces: extraction field configuration and BigParser test rows
- Approved replacement needs: table shell, header, row, cell overflow, hover, scrolling, and responsive behavior
- Retire when: both admin tables use the approved table component

### [ ] Toggle Switches

- Legacy file: `src/legacy-design-system/toggle.css`
- Classes: `.ds-toggle`, `.ds-toggle__track`
- Current surfaces: extraction and search field enablement controls
- Approved replacement needs: checked, unchecked, focus-visible, disabled, keyboard, and accessible label behavior
- Retire when: all field configuration switches use the approved toggle component

### [ ] Button Icon And Danger Variants

- Legacy file: `src/legacy-design-system/buttons.css`
- Classes: `.ds-button > svg`, `.ds-button--icon`, `.ds-button--danger`
- Current surfaces: icon sizing, icon-only controls, and destructive actions
- Approved replacement needs: canonical icon slot, icon-only button, and destructive button treatment
- Retire when: approved button primitives cover all three variants and legacy selectors have no consumers

### [ ] Semantic Color Tokens

- Legacy file: `src/legacy-design-system/compatibility.tokens.css`
- Tokens: accent surface/border plus success, warning, and danger surfaces and borders
- Current consumers: form focus states and feedback variants
- Approved replacement needs: semantic state token set with accessible foreground, surface, and border combinations
- Retire when: the approved foundation package defines equivalent tokens and all consumers use them

### [ ] Heading Typography Tokens

- Legacy file: `src/legacy-design-system/compatibility.tokens.css`
- Tokens: heading/title sizes and line heights
- Current consumers: panel and section headings
- Approved replacement needs: compact panel heading and page title typography contracts
- Retire when: approved typography tokens cover both contexts

## Approved Components Already Excluded

These components are already supplied by `src/design-system` and must not be recreated in the compatibility layer:

- Login
- Upload
- Side menu
- Modal and command palette
- Select menu
- Pills and pill buttons
- Scrollbars and scroll shell
- Context menu
- Bars
