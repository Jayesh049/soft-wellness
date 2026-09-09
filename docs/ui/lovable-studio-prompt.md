# Willow UI Studio — first build prompt

Create a **static visual studio** (no backend, no database, no auth API) with three screens that match an existing healthcare Next.js app. Use these exact tokens and typefaces. Do not use purple-on-white, glow, or generic shadcn dashboard chrome.

**Dark auth (default)**
- Background `#08090a` with a faint indigo radial (`#5e6ad2` at ~16% opacity top-right).
- Centered glass card, max-width 440px, `backdrop-filter` blur, border `rgba(255,255,255,0.14)`, radius 12px.
- Heading: Cormorant Garamond, “Welcome back” (sign-in) / “Create account” (sign-up).
- Subtitle uppercase 12px: “Doctor & patient platform · sign in with your registered account”.
- Tabs: Sign in | Sign up. Role toggle on signup: Patient (default, indigo fill) | Doctor.
- Fields: Full name (signup), Email, Password. Primary button indigo `#5e6ad2` “Sign in” / “Sign up”.
- Google button stays white. Footer link “New here? Sign up”.
- Inter for UI text. Focus ring indigo.

**Patient platform shell (Soft Wellness)**
- Full-viewport mint `#f6f8f5`. Left sidebar 248px, `#f4f7f5`, sage text `#6b7c74`, active item `#e8f0e9` / `#3e563c`.
- Main pane: one composition — page title in Cormorant, short supporting line, no KPI strip, no card grid in the first viewport.
- Nav labels: Home, Appointments, Messages, Health records, Profile (static).

**Report analyzer landing (Willow)**
- Forest/sage/cream: forest `#3c5948`, cream `#f7f8f5`, sage `#dceee6`.
- 220px white left rail branded WILLOW / FOREST · SAGE. Nav: Home, How it works, What we check, Privacy.
- Forest top bar, heading **Lab report helper** in Cormorant, dashed dropzone, primary analyze control.
- No indigo app chrome on this screen.

Output three routes or tabs only. Dummy form fields. No login logic, no database.
