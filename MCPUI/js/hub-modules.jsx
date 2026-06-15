// hub-modules.jsx — composable dashboard modules. Theme drives colors via CSS vars.
const { Icon } = window;

// ── Sidebar ──
function Sidebar({ active = 'hub' }) {
  const { NAV, DOCTOR } = window;
  return (
    <aside className="hb-side">
      <div className="hb-brand">
        <div className="hb-brand-mark"><Icon name="leaf" size={20} /></div>
        <div className="hb-brand-tx">
          <b>Dr. Jungle</b>
          <span>Medical Hub</span>
        </div>
      </div>
      <nav className="hb-nav">
        {NAV.map(n => (
          <a key={n.id} className={'hb-nav-i' + (n.id === active ? ' on' : '')}>
            <Icon name={n.icon} size={19} />
            <span>{n.label}</span>
            {n.badge && <em className="hb-nav-badge">{n.badge}</em>}
          </a>
        ))}
      </nav>
      <div className="hb-side-foot">
        <div className="hb-docmini">
          <div className="hb-avatar">{DOCTOR.initials}</div>
          <div className="hb-docmini-tx">
            <b>{DOCTOR.name}</b>
            <span><Icon name="shield" size={12} /> Verified</span>
          </div>
          <Icon name="chevron" size={16} />
        </div>
      </div>
    </aside>
  );
}

// ── Topbar ──
function Topbar() {
  return (
    <header className="hb-top">
      <div className="hb-crumb">
        <span>Medical Hub</span>
        <Icon name="chevron" size={14} />
        <b>Overview</b>
      </div>
      <label className="hb-search">
        <Icon name="search" size={17} />
        <input placeholder="Ask the corpus · 37 MBBS textbooks, 76 lab elements…" readOnly />
        <kbd>⌘K</kbd>
      </label>
      <div className="hb-top-act">
        <button className="hb-ico-btn"><Icon name="bell" size={18} /><i className="hb-dot" /></button>
        <button className="hb-ico-btn"><Icon name="settings" size={18} /></button>
      </div>
    </header>
  );
}

// ── Hero with female-doctor image slot ──
function Hero({ themeKey }) {
  const { DOCTOR } = window;
  return (
    <section className="hb-hero">
      <div className="hb-hero-tx">
        <span className="hb-kick"><Icon name="sun" size={14} /> Tuesday · 14 June · Good morning</span>
        <h1>Namaste, {DOCTOR.name.split(' ')[1]} 🌿</h1>
        <p className="hb-tagline">Be Healthy · Be Happy · <b>Nature Heals</b></p>
        <p className="hb-hero-sub">
          You have <b>8 consultations</b> and <b>5 lab reports</b> waiting. Three care gaps
          need a clinical decision today.
        </p>
        <div className="hb-hero-cta">
          <button className="hb-btn hb-btn-pri"><Icon name="plus" size={16} /> New consultation</button>
          <button className="hb-btn hb-btn-ghost"><Icon name="file" size={16} /> Analyze a report</button>
        </div>
      </div>
      <div className="hb-hero-art">
        <div className="hb-art-glow" />
        <span className="hb-sprig hb-sprig-1"><Icon name="leaf" size={26} /></span>
        <span className="hb-sprig hb-sprig-2"><Icon name="leaf" size={18} /></span>
        <image-slot
          id={'drjungle-' + themeKey}
          shape="rounded" radius="26"
          placeholder="Drop your Dr. Meera (female) illustration"
          style={{ width: '240px', height: '240px' }}
        ></image-slot>
        <div className="hb-art-badge"><Icon name="shield" size={13} /> DigiLocker verified</div>
      </div>
    </section>
  );
}

// ── Stat tiles ──
function Stats() {
  const { STATS } = window;
  return (
    <section className="hb-stats">
      {STATS.map(s => (
        <div className="hb-stat" key={s.label}>
          <div className="hb-stat-ico"><Icon name={s.icon} size={18} /></div>
          <div className="hb-stat-num">{s.value}</div>
          <div className="hb-stat-lbl">{s.label}</div>
          <div className={'hb-stat-sub t-' + s.trend}>{s.sub}</div>
        </div>
      ))}
    </section>
  );
}

// ── Card shell ──
function Card({ title, action, icon, children, className = '' }) {
  return (
    <div className={'hb-card ' + className}>
      <div className="hb-card-head">
        <div className="hb-card-title">{icon && <Icon name={icon} size={17} />}<h3>{title}</h3></div>
        {action && <button className="hb-card-act">{action}<Icon name="chevron" size={14} /></button>}
      </div>
      {children}
    </div>
  );
}

// ── Disease pipelines grid ──
function DiseaseGrid() {
  const { DISEASES } = window;
  const labels = { low: 'Low', med: 'Watch', high: 'High' };
  return (
    <Card title="Disease Pipelines" icon="pulse" action="All 20" className="hb-card-pipe">
      <div className="hb-dgrid">
        {DISEASES.map(d => (
          <div className="hb-dchip" key={d.name}>
            <div className={'hb-dchip-ico r-' + d.risk}><Icon name={d.icon} size={18} /></div>
            <div className="hb-dchip-tx">
              <b>{d.name}</b>
              <span>{d.mod}</span>
            </div>
            <em className={'hb-risk r-' + d.risk}>{labels[d.risk]}</em>
          </div>
        ))}
      </div>
      <div className="hb-dgrid-more">+ 8 more pipelines · imaging, signal & clinical</div>
    </Card>
  );
}

// ── Recent report analyzer card ──
function ReportCard() {
  const { REPORT } = window;
  const bandLabel = { low: 'Low risk', med: 'Medium risk', high: 'High risk' };
  return (
    <Card title="Latest Report Analysis" icon="file" action="History">
      <div className="hb-report">
        <div className="hb-report-top">
          <div>
            <b className="hb-report-pt">{REPORT.patient}</b>
            <span className="hb-report-panel">{REPORT.panel} · {REPORT.elements} elements parsed</span>
          </div>
          <em className={'hb-band r-' + REPORT.band}>{bandLabel[REPORT.band]}</em>
        </div>
        <div className="hb-report-primary">
          <Icon name="spark" size={15} />
          <span>Primary signal: <b>{REPORT.primary}</b> · {REPORT.score}</span>
        </div>
        <div className="hb-organmini">
          {REPORT.organs.map(o => (
            <div className="hb-omini" key={o.name}>
              <div className="hb-omini-top"><span>{o.name}</span><b>{o.v}</b></div>
              <div className="hb-omini-bar"><i style={{ width: o.v + '%' }} /></div>
            </div>
          ))}
        </div>
        <div className="hb-cite"><Icon name="book" size={13} /> {REPORT.citation} · MBBS RAG citation</div>
      </div>
    </Card>
  );
}

// ── Consultations list ──
function Consults() {
  const { CONSULTS } = window;
  return (
    <Card title="Today's Consultations" icon="chat" action="Schedule">
      <div className="hb-consults">
        {CONSULTS.map(c => (
          <div className="hb-consult" key={c.time + c.name}>
            <div className="hb-c-time"><b>{c.time}</b></div>
            <div className="hb-c-body">
              <b>{c.name}</b>
              <span>{c.reason}</span>
            </div>
            <div className="hb-c-meta">
              <em className="hb-c-kind"><Icon name={c.kind === 'Video' ? 'video' : c.kind === 'Chat' ? 'chat' : 'users'} size={12} /> {c.kind}</em>
              <em className={'hb-c-status s-' + c.status}>{c.status}</em>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Nature Heals / Yoga card ──
function YogaCard() {
  const { YOGA } = window;
  return (
    <div className="hb-card hb-yoga">
      <div className="hb-yoga-head">
        <div className="hb-yoga-lotus"><Icon name="leaf" size={20} /></div>
        <div>
          <span className="hb-yoga-kick">Nature Heals · Vedic care</span>
          <h3>Yoga plan for {YOGA.forDisease}</h3>
        </div>
      </div>
      <div className="hb-yoga-practices">
        {YOGA.practices.map(p => <span className="hb-asana" key={p}>{p}</span>)}
      </div>
      <div className="hb-yoga-row"><Icon name="clock" size={14} /> {YOGA.duration}</div>
      <div className="hb-yoga-contra"><Icon name="alert" size={14} /> {YOGA.contra}</div>
      <div className="hb-yoga-src"><Icon name="book" size={13} /> {YOGA.source}</div>
    </div>
  );
}

// ── Organ health rings strip ──
function OrgansStrip() {
  const { ORGANS } = window;
  const tone = v => v >= 85 ? 'low' : v >= 70 ? 'med' : 'high';
  return (
    <Card title="Organ Health · 10 systems" icon="organ" action="Wizard" className="hb-card-organs">
      <div className="hb-organs">
        {ORGANS.map(o => (
          <div className="hb-organ" key={o.name}>
            <div className="hb-ring" style={{ '--p': o.v, '--rc': 'var(--risk-' + tone(o.v) + ')' }}>
              <div className="hb-ring-in"><Icon name={o.icon} size={16} /></div>
            </div>
            <b>{o.v}</b>
            <span>{o.name}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

Object.assign(window, {
  Sidebar, Topbar, Hero, Stats, Card, DiseaseGrid, ReportCard, Consults, YogaCard, OrgansStrip,
});
