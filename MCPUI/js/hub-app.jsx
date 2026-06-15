// hub-app.jsx — parametrized Dashboard + 5-artboard design canvas
const { Sidebar, Topbar, Hero, Stats, DiseaseGrid, ReportCard, Consults, YogaCard, OrgansStrip } = window;
const { DesignCanvas, DCSection, DCArtboard, DCPostIt } = window;

function themeVars(t) {
  const v = t.vars;
  return {
    '--bg': v.bg, '--bg2': v.bg2, '--surface': v.surface, '--surface2': v.surface2,
    '--border': v.border, '--text': v.text, '--soft': v.soft, '--mute': v.mute,
    '--primary': v.primary, '--primary-soft': v.primarySoft, '--on-primary': v.onPrimary,
    '--accent': v.accent, '--accent-soft': v.accentSoft,
    '--risk-low': v.riskLow, '--risk-med': v.riskMed, '--risk-high': v.riskHigh,
    '--radius': v.radius, '--shadow': v.shadow,
    '--side-bg': v.sideBg, '--side-text': v.sideText,
    '--side-active-bg': v.sideActiveBg, '--side-active': v.sideActive,
    '--hero-bg': v.heroBg, '--ring': v.ring, '--display': t.display,
  };
}

function Dashboard({ theme }) {
  return (
    <div className="hb" data-variant={theme.variant} data-dark={!!theme.dark} style={themeVars(theme)}>
      <Sidebar active="hub" />
      <div className="hb-main">
        <Topbar />
        <div className="hb-scroll">
          <Hero themeKey={theme.key} />
          <Stats />
          <div className="hb-cols">
            <div className="hb-col hb-col-l">
              <DiseaseGrid />
              <ReportCard />
            </div>
            <div className="hb-col hb-col-r">
              <Consults />
              <YogaCard />
            </div>
          </div>
          <OrgansStrip />
        </div>
      </div>
    </div>
  );
}

function App() {
  const { THEMES } = window;
  return (
    <DesignCanvas>
      <DCSection
        id="hub"
        title="Dr. Jungle · Medical Hub"
        subtitle="Five calm directions of the doctor dashboard — same modules, different soul. Drop your female-doctor illustration into the hero slot of whichever you pick."
      >
        {THEMES.map(t => (
          <DCArtboard
            key={t.key}
            id={t.key}
            label={t.no + ' · ' + t.sanskrit + ' ' + t.name + ' — ' + t.blurb}
            width={1380}
            height={1400}
          >
            <Dashboard theme={t} />
          </DCArtboard>
        ))}
      </DCSection>
    </DesignCanvas>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
