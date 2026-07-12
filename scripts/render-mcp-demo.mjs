// Render the captured MCP timeline into a self-contained, auto-playing HTML
// "video" demo (docs/mcp-demo/index.html) that walks the flow stage by stage:
// MCP client -> transport -> server -> handleToolCall -> tool -> source.
// Run after the automator: npm run demo:mcp:render
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(root, "docs", "mcp-demo");
const TL = join(OUT_DIR, "timeline.json");

if (!existsSync(TL)) {
  console.error("timeline.json not found — run `npm run demo:mcp` first.");
  process.exit(1);
}
const data = JSON.parse(readFileSync(TL, "utf8"));

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>MCP end-to-end demo — Agents Assemble</title>
<style>
  :root{--bg:#070f11;--panel:#0e1a1d;--panel2:#12262a;--bdr:#1d3a40;--txt:#e7f5f3;--txt2:#9fc4c0;--txt3:#6a8c89;
        --acc:#34d3bf;--lime:#9ee06a;--pass:#36d399;--deg:#fbbd23;--fail:#f87272;--r:14px;font-family:ui-sans-serif,system-ui,Segoe UI,Roboto,sans-serif}
  *{box-sizing:border-box}
  body{margin:0;background:radial-gradient(1200px 600px at 70% -10%,#0c2a2e,var(--bg));color:var(--txt);min-height:100vh}
  .wrap{max-width:1080px;margin:0 auto;padding:22px}
  h1{font-size:20px;margin:0 0 2px}
  .sub{color:var(--txt3);font-size:12.5px;margin-bottom:16px}
  .counts span{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:3px 9px;margin-right:6px}
  .cp{background:rgba(54,211,153,.16);color:var(--pass)} .cd{background:rgba(251,189,35,.16);color:var(--deg)} .cf{background:rgba(248,114,114,.16);color:var(--fail)}
  .stages{display:flex;gap:8px;align-items:stretch;margin:14px 0 18px}
  .stage{flex:1;border:1px solid var(--bdr);border-radius:12px;background:var(--panel);padding:11px 10px;text-align:center;transition:.25s;position:relative}
  .stage .t{font-size:12px;font-weight:700} .stage .d{font-size:10px;color:var(--txt3);margin-top:2px}
  .stage.on{border-color:var(--acc);background:linear-gradient(180deg,#10363a,var(--panel));box-shadow:0 0 0 1px var(--acc),0 8px 24px -12px var(--acc)}
  .arrow{align-self:center;color:var(--txt3);font-size:16px}
  .card{border:1px solid var(--bdr);border-radius:var(--r);background:var(--panel);padding:18px;min-height:230px}
  .row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .badge{font-size:11px;font-weight:800;border-radius:999px;padding:3px 10px;letter-spacing:.03em}
  .b-PASS{background:rgba(54,211,153,.16);color:var(--pass)} .b-DEGRADED{background:rgba(251,189,35,.16);color:var(--deg)} .b-FAIL{background:rgba(248,114,114,.16);color:var(--fail)}
  .stepno{font-size:11px;color:var(--txt3);font-weight:700}
  .title{font-size:17px;font-weight:700;margin:8px 0 2px}
  .tool{font-family:ui-monospace,monospace;font-size:12px;color:var(--lime)}
  .lay{font-size:11px;color:var(--acc);margin-top:2px}
  pre{background:#06141600;border:1px solid var(--bdr);border-radius:10px;padding:10px;font-size:11px;line-height:1.5;
      color:var(--txt2);max-height:150px;overflow:auto;white-space:pre-wrap;word-break:break-word;margin:10px 0 0}
  .lbl{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:var(--txt3);margin-top:10px}
  .note{font-size:11px;color:var(--deg);margin-top:8px}
  .ctrl{display:flex;align-items:center;gap:12px;margin:14px 0}
  button{background:var(--panel2);color:var(--txt);border:1px solid var(--bdr);border-radius:10px;padding:8px 12px;font-weight:600;cursor:pointer}
  button:hover{border-color:var(--acc)}
  .prog{flex:1;height:7px;background:var(--panel2);border-radius:999px;overflow:hidden}
  .prog>i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--acc),var(--lime));transition:width .2s linear}
  .list{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px;margin-top:14px}
  .pill{display:flex;align-items:center;gap:7px;border:1px solid var(--bdr);border-radius:9px;background:var(--panel);padding:6px 8px;font-size:11px;cursor:pointer}
  .pill.active{border-color:var(--acc)} .dot{width:8px;height:8px;border-radius:50%}
  .d-PASS{background:var(--pass)} .d-DEGRADED{background:var(--deg)} .d-FAIL{background:var(--fail)}
  .foot{color:var(--txt3);font-size:11px;margin-top:18px}
</style></head>
<body><div class="wrap">
  <h1>🔌 MCP end-to-end demo — Agents Assemble</h1>
  <div class="sub">An MCP <b>client</b> drives the real server step by step: client → transport → server → <code>handleToolCall</code> → tool → source. Captured live.</div>
  <div class="counts" id="counts"></div>

  <div class="stages" id="stages"></div>

  <div class="card">
    <div class="row"><span class="stepno" id="sn"></span><span class="badge" id="bd"></span><span class="tool" id="tl"></span></div>
    <div class="title" id="ti"></div>
    <div class="lay" id="ly"></div>
    <div class="note" id="nt"></div>
    <div class="lbl" id="rq-l">Request</div><pre id="rq"></pre>
    <div class="lbl">Response (from handleToolCall)</div><pre id="rs"></pre>
  </div>

  <div class="ctrl">
    <button id="pp">⏸ Pause</button><button id="pv">⏮</button><button id="nx">⏭</button>
    <div class="prog"><i id="pi"></i></div>
    <button id="sp">1×</button>
  </div>

  <div class="list" id="list"></div>
  <div class="foot">Educational/demo only — synthetic data, not medical advice. To export a video, screen-record this page or host it on GitHub Pages.</div>
</div>
<script>
const DATA = ${JSON.stringify(data).replace(/</g, "\\u003c")};
const steps = DATA.steps || [];
const STAGES = [
  {key:"client", t:"MCP Client", d:"automator"},
  {key:"transport", t:"Transport", d:"HTTP /mcp"},
  {key:"server", t:"MCP Server", d:"list · call"},
  {key:"handle", t:"handleToolCall", d:"dispatch"},
  {key:"tool", t:"Tool + Source", d:"verify"}
];
const stagesEl = document.getElementById("stages");
STAGES.forEach((s,i)=>{
  const d=document.createElement("div"); d.className="stage"; d.id="st-"+s.key;
  d.innerHTML='<div class="t">'+s.t+'</div><div class="d">'+s.d+'</div>'; stagesEl.appendChild(d);
  if(i<STAGES.length-1){const a=document.createElement("div");a.className="arrow";a.textContent="\\u2192";stagesEl.appendChild(a);}
});
const c=DATA.counts||{};
document.getElementById("counts").innerHTML =
  '<span class="cp">'+(c.pass||0)+' PASS</span><span class="cd">'+(c.degraded||0)+' DEGRADED</span><span class="cf">'+(c.fail||0)+' FAIL</span>';

function activeStages(layer){
  const l=(layer||"").toLowerCase(); const on=new Set();
  if(l.includes("client"))on.add("client");
  if(l.includes("transport"))on.add("transport");
  if(l.includes("server")||l.includes("listtools"))on.add("server");
  if(l.includes("handletoolcall"))on.add("handle");
  if(l.includes("tool")||l.includes("source"))on.add("tool");
  // tool-call steps imply the whole chain up to the tool
  if(on.has("tool")){on.add("client");on.add("transport");on.add("server");on.add("handle");}
  if(on.size===0){on.add("server");}
  return on;
}
const list=document.getElementById("list");
steps.forEach((s,idx)=>{
  const p=document.createElement("div"); p.className="pill"; p.id="pill-"+idx;
  p.innerHTML='<span class="dot d-'+s.status+'"></span><span>'+String(s.n).padStart(2,"0")+' · '+(s.tool||s.layer.split(" ")[0])+'</span>';
  p.onclick=()=>{show(idx);pause();}; list.appendChild(p);
});

let i=0, timer=null, playing=true, speed=1;
function fmtReq(r){ if(r==null)return "—"; const s=typeof r==="string"?r:JSON.stringify(r,null,1); return s.length>600?s.slice(0,600)+" …":s; }
function show(n){
  i=((n%steps.length)+steps.length)%steps.length; const s=steps[i];
  const on=activeStages(s.layer);
  STAGES.forEach(st=>document.getElementById("st-"+st.key).classList.toggle("on",on.has(st.key)));
  document.getElementById("sn").textContent="STEP "+String(s.n).padStart(2,"0")+"/"+steps.length;
  const bd=document.getElementById("bd"); bd.textContent=s.status; bd.className="badge b-"+s.status;
  document.getElementById("tl").textContent=s.tool?("tool: "+s.tool):"";
  document.getElementById("ti").textContent=s.title;
  document.getElementById("ly").textContent="layer: "+s.layer+(s.ms?("  ·  "+s.ms+"ms"):"");
  document.getElementById("nt").textContent=s.note||"";
  const rql=document.getElementById("rq-l"), rq=document.getElementById("rq");
  if(s.request==null){rql.style.display="none";rq.style.display="none";}else{rql.style.display="";rq.style.display="";rq.textContent=fmtReq(s.request);}
  document.getElementById("rs").textContent=s.response||"—";
  document.querySelectorAll(".pill").forEach(p=>p.classList.remove("active"));
  document.getElementById("pill-"+i).classList.add("active");
  document.getElementById("pi").style.width=((i+1)/steps.length*100)+"%";
}
function dur(s){ return Math.min(5200, Math.max(2200, 1800+(s.ms||0))) / speed; }
function schedule(){ clearTimeout(timer); if(!playing)return; timer=setTimeout(()=>{show(i+1);schedule();}, dur(steps[i])); }
function play(){playing=true;document.getElementById("pp").textContent="⏸ Pause";schedule();}
function pause(){playing=false;document.getElementById("pp").textContent="▶ Play";clearTimeout(timer);}
document.getElementById("pp").onclick=()=>playing?pause():play();
document.getElementById("nx").onclick=()=>{show(i+1);pause();};
document.getElementById("pv").onclick=()=>{show(i-1);pause();};
document.getElementById("sp").onclick=()=>{speed=speed===1?2:speed===2?0.5:1;document.getElementById("sp").textContent=speed+"×";if(playing)schedule();};
show(0); play();
</script>
</body></html>`;

writeFileSync(join(OUT_DIR, "index.html"), html);
console.log(`Rendered docs/mcp-demo/index.html (${steps_count(data)} steps).`);
console.log("Open it in a browser to play the end-to-end MCP demo (screen-record for an .mp4).");
function steps_count(d) { return (d.steps || []).length; }
