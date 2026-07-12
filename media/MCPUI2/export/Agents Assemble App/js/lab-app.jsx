// lab-app.jsx — Body Health Map · Anatomy-Lab edition (cyan)
const { useState, useRef, useEffect, useCallback } = React;
const { Icon } = window;
const { ORGANS, STATUS, PINS, BADGE, SYSTEMS, THUMB_VIEWS, REPORT_META, computeScore } = window;

const byId = {};
ORGANS.forEach(o => { byId[o.id] = o; });
const SCORE = computeScore(ORGANS);

// ── stylized fallback anatomy body (data-URI) shown until user drops a render
const BODY_SVG = `
<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 600 880'>
  <defs>
    <radialGradient id='g' cx='50%' cy='34%' r='70%'>
      <stop offset='0%' stop-color='#163a3f'/><stop offset='55%' stop-color='#0e2429'/><stop offset='100%' stop-color='#081417'/>
    </radialGradient>
    <linearGradient id='m' x1='0' y1='0' x2='0' y2='1'>
      <stop offset='0%' stop-color='#3b6e72' stop-opacity='.55'/><stop offset='100%' stop-color='#1c4044' stop-opacity='.35'/>
    </linearGradient>
  </defs>
  <rect width='600' height='880' fill='url(#g)'/>
  <g fill='url(#m)' stroke='#5fd8d2' stroke-opacity='.14' stroke-width='1.4'>
    <circle cx='300' cy='96' r='58'/>
    <rect x='276' y='146' width='48' height='40' rx='18'/>
    <circle cx='214' cy='236' r='44'/><circle cx='386' cy='236' r='44'/>
    <path d='M214,240 Q210,206 252,202 L348,202 Q390,206 386,240 L374,470 Q368,556 318,562 L282,562 Q232,556 226,470 Z'/>
    <rect x='150' y='238' width='48' height='250' rx='24' transform='rotate(9 174 363)'/>
    <rect x='402' y='238' width='48' height='250' rx='24' transform='rotate(-9 426 363)'/>
    <rect x='250' y='548' width='52' height='250' rx='26' transform='rotate(2 276 673)'/>
    <rect x='298' y='548' width='52' height='250' rx='26' transform='rotate(-2 324 673)'/>
  </g>
  <g stroke='#5fd8d2' stroke-opacity='.12' stroke-width='1.2' fill='none'>
    <path d='M255,250 H345 M250,275 H350 M248,300 H352 M250,325 H350 M255,350 H345'/>
    <path d='M300,205 V470'/>
  </g>
</svg>`;
const BODY_URI = 'data:image/svg+xml;utf8,' + encodeURIComponent(BODY_SVG.trim());

// ─────────────────────────────────────────────────────────────
function TopBar() {
  return (
    <header className="lb-top">
      <div className="lb-top-l">
        <b className="lb-logo">Agents<span>Assemble</span></b>
        <nav className="lb-mainnav">
          <a>Platform</a><a>Diseases</a><a>Chat</a>
          <a className="on">Anatomy Lab</a><a>History</a>
        </nav>
      </div>
      <div className="lb-top-r">
        <button className="lb-ico"><Icon name="bell" size={18} /></button>
        <button className="lb-ico"><Icon name="clock" size={18} /></button>
        <div className="lb-user"><div className="lb-user-av">MN</div><span>Dr. Meera Nair</span></div>
      </div>
    </header>
  );
}

function Crumb({ organ }) {
  return (
    <div className="lb-crumb">
      <span>Report Analyzer</span><Icon name="chevron" size={13} />
      <span>Body Health Map</span><Icon name="chevron" size={13} />
      <b>{organ ? `${organ.system}` : 'Overview'}</b>
    </div>
  );
}

// ── Left: report card + organ-systems list
function LeftPanel({ selectedId, onSelect }) {
  const [open, setOpen] = useState(() => {
    const s = {}; SYSTEMS.forEach(sys => { s[sys.id] = !!sys.open; }); return s;
  });
  const reviewed = ORGANS.filter(o => !['soon', 'nodata'].includes(o.status)).length;
  const pct = Math.round(reviewed / ORGANS.length * 100);

  return (
    <aside className="lb-left">
      <div className="lb-card lb-report">
        <div className="lb-report-top">
          <div className="lb-report-ico"><Icon name="file" size={18} /></div>
          <button className="lb-dots"><Icon name="settings" size={16} /></button>
        </div>
        <h2>{REPORT_META.title}</h2>
        <p className="lb-report-by">Report by <a>{REPORT_META.by}</a></p>
        <div className="lb-prog">
          <div className="lb-prog-h"><span>ANALYSIS</span><span>{reviewed}/{ORGANS.length} ORGANS ({pct}%)</span></div>
          <div className="lb-prog-bar"><i style={{ width: pct + '%' }} /></div>
        </div>
        <div className="lb-report-rows">
          {REPORT_META.rows.map(r => (
            <div className="lb-report-row" key={r.k}><span>{r.k}</span><b>{r.v}</b></div>
          ))}
        </div>
      </div>

      <div className="lb-card lb-systems">
        <div className="lb-systems-h"><Icon name="organ" size={16} /> {SYSTEMS.length} Organ Systems</div>
        {SYSTEMS.map(sys => {
          const isOpen = open[sys.id];
          const organs = sys.organs.map(id => byId[id]).filter(Boolean);
          const hasSel = organs.some(o => o.id === selectedId);
          return (
            <div className={'lb-sys' + (hasSel ? ' has-sel' : '')} key={sys.id}>
              <button className="lb-sys-head" onClick={() => setOpen(s => ({ ...s, [sys.id]: !s[sys.id] }))}>
                <span className="lb-sys-name">{sys.name}</span>
                <span className="lb-sys-count">{organs.length}</span>
                <Icon name="chevron" size={15} />
              </button>
              {isOpen && (
                <div className="lb-sys-body">
                  {organs.map(o => {
                    const b = BADGE[o.status];
                    const sel = o.id === selectedId;
                    return (
                      <button key={o.id} className={'lb-orow' + (sel ? ' on' : '')} onClick={() => onSelect(o.id)}>
                        <span className={'lb-orow-mark' + (sel ? ' play' : '')}>
                          {sel ? <Icon name="chevron" size={12} /> : <span className="lb-orow-dot" style={{ background: STATUS[o.status].color }} />}
                        </span>
                        <span className="lb-orow-name">{o.name}</span>
                        <em className={'lb-badge t-' + b.tone}><Icon name="pulse" size={11} /> {b.label}</em>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

// ── Live 3D embed (chrome hidden), reused for zoom-box + fullscreen
function Embed({ model, onReady, dark }) {
  const ref = useRef(null);
  useEffect(() => {
    const f = ref.current; if (!f) return;
    const clean = () => {
      try {
        const d = f.contentDocument; if (!d) return;
        d.querySelectorAll('.top,.bot,.info,.hint').forEach(el => { el.style.display = 'none'; });
        const cc = d.querySelector('#cc'); if (cc) cc.style.background = 'transparent';
        if (d.body) d.body.style.background = dark ? '#04100f' : 'transparent';
        onReady && onReady();
      } catch (e) {}
    };
    f.addEventListener('load', clean);
    const t = setInterval(clean, 600); const s = setTimeout(() => clearInterval(t), 7000);
    return () => { f.removeEventListener('load', clean); clearInterval(t); clearTimeout(s); };
  }, [model]);
  return <iframe ref={ref} src={'uploads/' + model} title="3D organ" />;
}

// ── Center stage: body + pins + zoom-box + toolbar
function CenterStage({ organ, onSelect, onFull }) {
  const [zoom, setZoom] = useState(98);
  const [showPins, setShowPins] = useState(true);
  const pin = organ && PINS[organ.id];

  // place the zoom-box to the side of the pin, kept on-screen
  const boxPos = pin ? {
    left: pin.px < 50 ? `calc(${pin.px}% + 70px)` : 'auto',
    right: pin.px >= 50 ? `calc(${100 - pin.px}% + 70px)` : 'auto',
    top: `calc(${pin.py}% - 70px)`,
  } : null;

  return (
    <section className="lb-center">
      <div className="lb-stage">
        <div className="lb-bodywrap" style={{ transform: `scale(${zoom / 100})` }}>
          <image-slot id="anatomy-body" shape="rounded" radius="0" fit="contain"
            src={BODY_URI} placeholder="Drop a full-body anatomy render"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}></image-slot>

          {showPins && ORGANS.map(o => {
            const p = PINS[o.id]; if (!p) return null;
            const sel = organ && organ.id === o.id;
            const c = STATUS[o.status].color;
            return (
              <button key={o.id} className={'lb-pin' + (sel ? ' on' : '')}
                style={{ left: p.px + '%', top: p.py + '%', '--c': c }}
                onClick={() => onSelect(o.id)} title={o.name}>
                <span className="lb-pin-dot" />
                {sel && <span className="lb-pin-ring" />}
              </button>
            );
          })}

          {pin && (
            <div className="lb-zoom" style={boxPos}>
              <div className="lb-zoom-box">
                {organ.model
                  ? <Embed model={organ.model} dark />
                  : <div className="lb-zoom-empty"><Icon name={organ.icon} size={26} /></div>}
                <button className="lb-zoom-full" onClick={() => onFull(organ)} title="Fullscreen">
                  <Icon name="search" size={13} />
                </button>
                {organ.model && <span className="lb-zoom-hint">drag</span>}
              </div>
              <div className="lb-zoom-label">{organ.name}</div>
              <span className="lb-zoom-d1" /><span className="lb-zoom-d2" />
            </div>
          )}
        </div>
      </div>

      <div className="lb-tools">
        <div className="lb-tools-l">
          <button className="lb-tool" title="Layers"><Icon name="grid" size={17} /></button>
          <button className={'lb-tool' + (showPins ? ' on' : '')} onClick={() => setShowPins(v => !v)} title="Toggle markers"><Icon name="eye" size={17} /></button>
          <button className="lb-tool" onClick={() => setZoom(98)} title="Reset"><Icon name="settings" size={17} /></button>
        </div>
        <div className="lb-zoomctl">
          <button onClick={() => setZoom(z => Math.max(60, z - 12))}>−</button>
          <span>{zoom}%</span>
          <button onClick={() => setZoom(z => Math.min(150, z + 12))}>+</button>
        </div>
      </div>
    </section>
  );
}

// ── AI Action (live Claude with graceful fallback)
const AI_KINDS = {
  explain: { label: 'Explain clinically', icon: 'pulse' },
  notes:   { label: 'Add to notes',       icon: 'book' },
  compare: { label: 'Compare anatomy',     icon: 'organ' },
  quiz:    { label: 'Quiz me',             icon: 'spark' },
};

function buildPrompt(kind, organ) {
  const st = STATUS[organ.status].label;
  const f = organ.findings.map(x => `${x.label}: ${x.value}`).join('; ') || 'no abnormal values';
  const base = `Patient organ: ${organ.name} (${organ.system}). Overall status: ${st}. Report findings: ${f}.`;
  if (kind === 'explain') return `${base}\nGive a concise clinical interpretation for the treating doctor in 3-4 sentences: what the findings mean and the recommended next step. Plain prose, no headings.`;
  if (kind === 'compare') return `${base}\nIn 3-4 sentences, compare these findings against normal reference ranges and explain the clinical significance. Plain prose.`;
  if (kind === 'quiz') return `${base}\nWrite ONE short multiple-choice question (3 options labelled A, B, C) testing a clinician's understanding of this patient's ${organ.name} status, then state the correct option and a one-line rationale.`;
  return base;
}

function AIAction({ organ }) {
  const [active, setActive] = useState(null);
  const [loading, setLoading] = useState(false);
  const [out, setOut] = useState('');
  const cache = useRef({});

  useEffect(() => { setActive(null); setOut(''); setLoading(false); cache.current = {}; }, [organ.id]);

  const run = useCallback(async (kind) => {
    setActive(kind);
    if (kind === 'notes') {
      setOut(`Saved “${organ.name} — ${STATUS[organ.status].label}” and its report findings to this patient's notes.`);
      return;
    }
    const key = kind;
    if (cache.current[key]) { setOut(cache.current[key]); return; }
    setOut(''); setLoading(true);
    let text = '';
    try {
      if (window.claude && window.claude.complete) {
        text = await window.claude.complete(buildPrompt(kind, organ));
      }
    } catch (e) { text = ''; }
    if (!text || !text.trim()) {
      text = organ.clinical + '\n\n(Live AI unavailable — showing the saved clinical note.)';
    }
    cache.current[key] = text.trim();
    setLoading(false);
    setOut(text.trim());
  }, [organ]);

  return (
    <div className="lb-ai">
      <div className="lb-ai-h"><Icon name="spark" size={15} /> AI Action</div>
      <div className="lb-ai-grid">
        {Object.entries(AI_KINDS).map(([k, m]) => (
          <button key={k} className={'lb-ai-btn' + (active === k ? ' on' : '')} onClick={() => run(k)}>
            <Icon name={m.icon} size={15} /> {m.label}
          </button>
        ))}
      </div>
      {(loading || out) && (
        <div className="lb-ai-out">
          <div className="lb-ai-out-h">{active && AI_KINDS[active].label}{loading && ' · thinking…'}</div>
          {loading ? <div className="lb-ai-skel"><span /><span /><span /></div>
            : <p>{out}</p>}
        </div>
      )}
    </div>
  );
}

// ── Score donut
function ScoreDonut() {
  const pct = SCORE.pct;
  const msg = pct >= 80 ? 'LOOKING GOOD!' : pct >= 60 ? 'NEEDS ATTENTION' : 'ACTION NEEDED';
  return (
    <div className="lb-card lb-score">
      <div className="lb-score-h"><Icon name="shield" size={15} /> Body Health Score</div>
      <div className="lb-score-row">
        <div className="lb-donut" style={{ '--p': pct }}>
          <div className="lb-donut-in"><b>{pct}%</b></div>
        </div>
        <div className="lb-score-tx">
          <em className="lb-score-chip">{msg}</em>
          <div className="lb-score-big">{SCORE.good} <span>/ {SCORE.total}</span></div>
          <span className="lb-score-sub">organs in healthy range</span>
        </div>
      </div>
    </div>
  );
}

function NextPath({ onSelect }) {
  const next = ORGANS.find(o => ['high', 'low'].includes(o.status));
  if (!next) return null;
  const b = BADGE[next.status];
  return (
    <div className="lb-card lb-next">
      <div className="lb-next-h"><Icon name="chevron" size={14} /> Next: review</div>
      <button className="lb-next-row" onClick={() => onSelect(next.id)}>
        <span>{next.name}</span>
        <em className={'lb-badge t-' + b.tone}><Icon name="pulse" size={11} /> {b.label}</em>
      </button>
    </div>
  );
}

// ── Right panel
function RightPanel({ organ, onSelect }) {
  const st = STATUS[organ.status]; const b = BADGE[organ.status];
  return (
    <aside className="lb-right">
      <div className="lb-card lb-detail">
        <h1>{organ.name}</h1>
        <span className="lb-detail-sys">{organ.system}</span>
        <div className="lb-thumbs">
          {THUMB_VIEWS.map((v, i) => (
            <div className={'lb-thumb' + (i === 0 ? ' on' : '')} key={v}>
              <image-slot id={`thumb-${organ.id}-${i}`} shape="rounded" radius="11" fit="cover"
                placeholder={v} style={{ width: '100%', height: '100%' }}></image-slot>
            </div>
          ))}
        </div>
        <div className="lb-detail-badges">
          <em className="lb-badge t-status" style={{ '--c': st.color, '--soft': st.soft }}>
            <span className="lb-bdot" /> {b.label}
          </em>
          {organ.score && organ.score !== '—' && <em className="lb-detail-score">{organ.score}</em>}
        </div>
        <p className="lb-detail-desc">{organ.desc}</p>
        {organ.findings.length > 0 && (
          <div className="lb-findings">
            {organ.findings.map(f => (
              <div className="lb-finding" key={f.label}>
                <span>{f.label}</span>
                <b style={{ color: STATUS[f.tone].color }}>{f.value}</b>
              </div>
            ))}
          </div>
        )}
        <AIAction organ={organ} />
        <button className="lb-continue">Continue to elements</button>
      </div>
      <ScoreDonut />
      <NextPath onSelect={onSelect} />
    </aside>
  );
}

// ── Fullscreen 3D
function FullViewer({ organ, onClose }) {
  useEffect(() => {
    const esc = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const st = STATUS[organ.status];
  return (
    <div className="lb-full">
      <div className="lb-full-bar">
        <div className="lb-full-t"><b>{organ.name}</b><span>{organ.system}</span></div>
        <em className="lb-badge t-status" style={{ '--c': st.color, '--soft': st.soft }}>
          <span className="lb-bdot" /> {STATUS[organ.status].label} · {organ.score}
        </em>
        <button className="lb-full-x" onClick={onClose}><Icon name="plus" size={20} /></button>
      </div>
      <div className="lb-full-stage"><Embed model={organ.model} dark /></div>
      <div className="lb-full-hint">drag to rotate · scroll to zoom · Esc to close</div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
function App() {
  const [selId, setSelId] = useState('heart');
  const [full, setFull] = useState(null);
  const organ = byId[selId];
  return (
    <div className="lb">
      <TopBar />
      <Crumb organ={organ} />
      <div className="lb-grid">
        <LeftPanel selectedId={selId} onSelect={setSelId} />
        <CenterStage organ={organ} onSelect={setSelId} onFull={setFull} />
        <RightPanel organ={organ} onSelect={setSelId} />
      </div>
      {full && full.model && <FullViewer organ={full} onClose={() => setFull(null)} />}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
