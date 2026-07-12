// aa-shell.jsx — shared Sidebar + TopBar for the Agents Assemble app
const { Icon } = window;

const AA_NAV = [
  { id: 'dp', label: 'Doctors & Patients', href: '#' },
  { id: 'dh', label: 'Disease Hub', href: '#', badge: '20' },
  { id: 'chat', label: 'Patient Chat', href: 'Patient Chat.html' },
  { id: 'report', label: 'Report Analyzer', href: 'Report Analyzer.html' },
  { id: 'history', label: 'History', href: '#' },
  { id: 'about', label: 'About & Sources', href: '#' },
];
const AA_CATS = [
  { em: '🩻', label: 'Imaging (12)' },
  { em: '🩺', label: 'Clinical (6)' },
  { em: '🔬', label: 'Signal (2)' },
  { em: '🤖', label: 'ML Sidecar' },
];
const AA_TABS = [
  { label: 'Platform', href: '#' },
  { label: 'Diseases', href: '#' },
  { label: 'Chat', href: 'Patient Chat.html' },
  { label: 'Report', href: 'Report Analyzer.html' },
  { label: 'History', href: '#' },
  { label: 'About', href: '#' },
];

function AASidebar({ active }) {
  return (
    <aside className="aa-side">
      <a className="aa-brand" href="Report Analyzer.html">
        <div className="aa-brand-mark">🌿</div>
        <div className="aa-brand-tx">
          <b>Agents <span>Assemble</span></b>
          <em>Medical Intelligence</em>
        </div>
      </a>
      <div className="aa-side-label">Navigation</div>
      <nav className="aa-nav">
        {AA_NAV.map(n => (
          <a key={n.id} href={n.href} className={'aa-nav-i' + (n.id === active ? ' on' : '')}>
            <span className="aa-nav-dot" />
            <span className="aa-nav-tx">{n.label}</span>
            {n.badge && <em className="aa-nav-badge">{n.badge}</em>}
          </a>
        ))}
      </nav>
      <div className="aa-side-label">Disease Categories</div>
      <div className="aa-nav">
        {AA_CATS.map(c => (
          <a key={c.label} className="aa-cat" href="#">
            <span className="em">{c.em}</span><span>{c.label}</span><span className="chev">▸</span>
          </a>
        ))}
      </div>
      <div className="aa-side-foot">
        <div className="aa-mcp"><span className="live" /> MCP Tester Active</div>
      </div>
    </aside>
  );
}

function AATopBar({ title, sub, tab, tags }) {
  return (
    <header className="aa-top">
      <div className="aa-top-tx">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="aa-top-r">
        <a className="aa-themepill" href="Body Health Lab.html">
          <span className="sw" /> Body Health Lab <span className="chev">▾</span>
        </a>
        <nav className="aa-tabs">
          {AA_TABS.map(t => (
            <a key={t.label} href={t.href} className={'aa-tab' + (t.label === tab ? ' on' : '')}>{t.label}</a>
          ))}
        </nav>
      </div>
    </header>
  );
}

function AAFrame({ active, title, sub, tab, children }) {
  return (
    <div className="aa">
      <AASidebar active={active} />
      <div className="aa-main">
        <AATopBar title={title} sub={sub} tab={tab} />
        <div className="aa-scroll">{children}</div>
      </div>
    </div>
  );
}

Object.assign(window, { AASidebar, AATopBar, AAFrame });
