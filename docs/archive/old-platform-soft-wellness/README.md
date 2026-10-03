# Old Doctors & Patients screens (Soft Wellness), archived

These files were the signed-in Doctors & Patients area before it was rebuilt in three
themes (Nordic Morning, Deep Harbor and Sage Journal). Nothing imports them any more.
They were moved here, not deleted, so the old screens can still be read and compared.

- `frontend/components/platform/Soft*.tsx`: the old sections (home, appointments, care
  team, conversation list, messages, billing, reminders, health records, patient and
  doctor profiles) and their line icons (`SoftNavIcons.tsx`).
- `frontend/components/platform/LegacyPanels.tsx`: the panels that used to sit inside
  `PlatformApp.tsx` (question board, consultation, ratings, earnings, settings and the
  old dialogs), kept in one file when the new views replaced them.
- `frontend/components/platform/desk/`, `billing/`, `DailyHero.tsx`, `GardenRiverArt.tsx`,
  `CareTeamLeaf.tsx`: their decoration (desk props, daily leaves, the garden hero).
- `frontend/styles/soft-wellness-shell.css`: their stylesheet. Every rule in it was scoped
  to `.platform-root[data-wellness="soft"]`, which the new shell no longer renders.

The live code is in `frontend/components/platform/views/` (one file per section, three
layouts each), `frontend/components/platform/pt/` (theme, shells, icons, formatting) and
`frontend/styles/pt/` (tokens and one stylesheet per section).
