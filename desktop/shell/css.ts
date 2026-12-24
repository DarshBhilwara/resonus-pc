/** The look of the desktop layout. Colours come from the app's theme (`--rs-*`,
 *  set in Shell.tsx), so its accents and tints apply here too. */
export const GAP = 8;
export const TOP = 64;
export const BOTTOM = 80;
export const RAIL = 72;

const CSS = `
.rs,.rs *{box-sizing:border-box}
.rs{position:fixed;z-index:5;color:var(--rs-text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:14px;user-select:none;-webkit-user-select:none}
:where(.rs,.rs-inpage) button{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.rs button:focus-visible,.rs-row:focus-visible{outline:2px solid var(--rs-text);outline-offset:2px}
.rs button:disabled{opacity:.35;cursor:default}
:where(.rs) input:not([type=range]){all:unset;flex:1;min-width:0;color:var(--rs-text);font-size:15px;user-select:text;-webkit-user-select:text}
.rs input::placeholder{color:var(--rs-sub)}
.rs a,.rs-link{color:inherit;text-decoration:none;cursor:pointer}
.rs a:hover,.rs-link:hover{text-decoration:underline}
.rs-cut{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
.rs-sub{color:var(--rs-sub);font-size:13px}
.rs-dim{opacity:.75;transition:opacity .12s,transform .12s}.rs-dim:hover{opacity:1;transform:scale(1.05)}
.rs-dim.on{opacity:1;position:relative}
.rs-dim.on::after{content:"";position:absolute;bottom:-7px;left:50%;width:4px;height:4px;margin-left:-2px;border-radius:2px;background:var(--rs-accent)}
.rs-dim.plain::after{display:none}
body.rs-on{background:var(--rs-outer)!important}
body.rs-on #root>*{border-radius:8px;overflow:hidden}

.rs-top{top:0;left:0;right:0;height:${TOP}px;padding:0 ${GAP * 2}px;display:grid;grid-template-columns:minmax(max-content,1fr) minmax(200px,560px) minmax(max-content,1fr);align-items:center;gap:16px}
.rs-top>div{display:flex;align-items:center;gap:8px;min-width:0}
.rs-round{width:48px;height:48px;border-radius:24px;background:var(--rs-raised)}
.rs-round:hover{background:var(--rs-hover);transform:scale(1.03)}
.rs-search{flex:1;height:48px;border-radius:24px;background:var(--rs-raised);display:flex;align-items:center;gap:12px;padding:0 12px 0 14px;border:2px solid transparent;min-width:0}
.rs-search:hover{background:var(--rs-hover)}
.rs-search:focus-within{border-color:var(--rs-text)}
.rs-search .cut{width:1px;height:24px;background:var(--rs-line)}
.rs-pill{height:32px;padding:0 14px;border-radius:16px;background:var(--rs-raised);font-weight:600;font-size:13px;gap:8px}
.rs-pill:hover{background:var(--rs-hover)}
.rs-pill.live{background:var(--rs-accent);color:var(--rs-on-accent)}

.rs-panel{top:${TOP}px;bottom:${BOTTOM + GAP}px;border-radius:8px;background:var(--rs-bg);overflow:hidden;display:flex;flex-direction:column}
.rs-lib{left:${GAP}px}
.rs-right{right:${GAP}px}
.rs-head{display:flex;align-items:center;gap:8px;padding:14px 16px 8px}
.rs-head b{font-size:16px}
.rs-chips::-webkit-scrollbar{display:none}
.rs-chips{display:flex;gap:8px;padding:6px 16px 10px;overflow-x:auto}
.rs-chip{height:30px;padding:0 12px;border-radius:15px;background:var(--rs-raised);font-size:13px;white-space:nowrap}
.rs-chip:hover{background:var(--rs-hover)}
.rs-chip.on{background:var(--rs-text);color:var(--rs-bg)}
.rs-tools{display:flex;align-items:center;gap:8px;padding:2px 14px 6px;min-height:34px}
.rs-find{display:flex;align-items:center;gap:8px;flex:1;height:32px;border-radius:4px;padding:0 8px}
.rs-find.open{background:var(--rs-raised)}
.rs-find input{font-size:13px!important}
.rs-scroll{flex:1;overflow-y:auto;overflow-x:hidden;padding:0 8px 8px}
.rs-item{display:flex;align-items:center;gap:12px;padding:8px;border-radius:6px;cursor:pointer;min-width:0}
.rs-item:hover{background:var(--rs-raised)}
.rs-item.here{background:var(--rs-hover)}
.rs-item.drop{background:var(--rs-accent);color:var(--rs-on-accent)}
.rs-item.drop .rs-sub{color:inherit}
.rs-item .txt{flex:1;min-width:0;line-height:1.35}
.rs-item .name{font-size:15px}
.rs-item.playing .name{color:var(--rs-accent)}
.rs-art{position:relative;flex-shrink:0;overflow:hidden}
.rs-art .go{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55)}
.rs-item:hover .rs-art .go{display:flex}
.rs-grip{position:fixed;z-index:6;top:${TOP}px;bottom:${BOTTOM + GAP}px;width:${GAP}px;cursor:col-resize}
.rs-grip:hover::after{content:"";position:absolute;left:3px;top:8px;bottom:8px;width:1px;background:var(--rs-sub)}

.rs-bar{left:0;right:0;bottom:0;height:${BOTTOM}px;padding:0 ${GAP * 2}px;display:grid;grid-template-columns:minmax(180px,1fr) minmax(300px,1.35fr) minmax(180px,1fr);align-items:center;gap:16px}
.rs-now{display:flex;align-items:center;gap:14px;min-width:0}
.rs-now .txt{min-width:0;line-height:1.45}
.rs-mid{display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.rs-keys{display:flex;align-items:center;gap:20px;height:34px}
.rs-play{width:34px;height:34px;border-radius:17px;background:var(--rs-text);color:var(--rs-bg)}
.rs-play:hover{transform:scale(1.06)}
.rs-time{display:flex;align-items:center;gap:8px;width:100%;font-size:12px;color:var(--rs-sub);font-variant-numeric:tabular-nums}
.rs-time span{min-width:38px}.rs-time span:first-child{text-align:right}
.rs-side{display:flex;align-items:center;justify-content:flex-end;gap:14px;min-width:0}
.rs-side .vol{display:flex;align-items:center;gap:6px;width:128px;flex-shrink:1;min-width:70px}
.rs-range{-webkit-appearance:none;appearance:none;flex:1;min-width:0;height:14px;margin:0;background:transparent;cursor:pointer}
.rs-range::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(to right,var(--rs-text) var(--at),var(--rs-track) var(--at))}
.rs-range:hover::-webkit-slider-runnable-track{background:linear-gradient(to right,var(--rs-accent) var(--at),var(--rs-track) var(--at))}
.rs-range::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;border-radius:6px;margin-top:-4px;background:var(--rs-text);opacity:0}
.rs-range:hover::-webkit-slider-thumb{opacity:1}

.rs-npv{padding:0 16px 16px;display:flex;flex-direction:column;gap:16px}
.rs-npv h2{margin:0;font-size:24px;font-weight:800;line-height:1.2}
.rs-box{background:var(--rs-raised);border-radius:8px;padding:14px}
.rs-box>header{display:flex;align-items:center;justify-content:space-between;font-weight:700;margin-bottom:10px}

.rs-list,.rs-inpage{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.rs-list{container-type:inline-size}
.rs-row,.rs-cols{display:grid;grid-template-columns:var(--num,0px) minmax(0,6fr) var(--alb,minmax(0,4fr)) 40px 52px 36px;align-items:center;column-gap:12px;padding:0 12px 0 4px}
.rs-row{height:56px;border-radius:4px;color:var(--rs-text);font-size:14px;user-select:none;-webkit-user-select:none;outline:none}
.rs-row:hover{background:var(--rs-veil)}
.rs-row:focus,.rs-row.on{background:var(--rs-veil2)}
.rs-row.off{opacity:.4}
.rs-row .num{text-align:center;color:var(--rs-sub);font-variant-numeric:tabular-nums;font-size:15px;display:flex;align-items:center;justify-content:center;height:100%}
.rs-row .go{display:none;cursor:pointer}
.rs-row:hover .go{display:flex}.rs-row:hover .no{display:none}
.rs-row .main{display:flex;align-items:center;gap:12px;min-width:0}
.rs-row .main .txt{min-width:0;line-height:1.4}
.rs-row .t{font-size:15px}
.rs-row.now .t,.rs-row.now .no{color:var(--rs-accent)}
.rs-row .line{display:flex;align-items:center;gap:5px;min-width:0}
.rs-row .sub{color:var(--rs-sub);font-size:13px}
.rs-row:hover .sub{color:var(--rs-text)}
.rs-row .hide{opacity:0}.rs-row:hover .hide,.rs-row:focus-within .hide{opacity:1}
.rs-row .end{text-align:right;color:var(--rs-sub);font-variant-numeric:tabular-nums}
.rs-row .mid{display:flex;justify-content:center}
.rs-cols{height:36px;color:var(--rs-sub);font-size:13px;border-bottom:1px solid var(--rs-line);margin-bottom:8px}
.rs-cols .num{text-align:center}.rs-cols .end{text-align:right}
@container (max-width:620px){.rs-row,.rs-cols{grid-template-columns:var(--num,0px) minmax(0,1fr) 0px 32px 48px 32px;column-gap:8px}.rs-row .alb,.rs-cols .alb{visibility:hidden}}

.rs-hero{display:flex;align-items:flex-end;gap:24px;padding:8px 0 24px;color:var(--rs-text)}
.rs-hero .pic{flex-shrink:0;border-radius:6px;overflow:hidden;box-shadow:0 8px 40px rgba(0,0,0,.5);cursor:pointer}
.rs-hero .txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:8px}
.rs-hero h1{margin:0;font-weight:900;letter-spacing:-.03em;line-height:1.08;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow-wrap:anywhere;padding-bottom:.06em}
.rs-hero .desc{color:var(--rs-sub);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer}
.rs-hero .desc.all{-webkit-line-clamp:unset}
.rs-acts{display:flex;align-items:center;gap:24px;padding:0 0 20px;color:var(--rs-text)}
.rs-acts .big{width:56px;height:56px;border-radius:28px;background:var(--rs-accent);color:var(--rs-on-accent)}
.rs-acts .big:hover{transform:scale(1.04)}
.rs-acts .sp{flex:1}
.rs-inpage input{all:unset;width:150px;font-size:14px;color:var(--rs-text)}
.rs-inpage .box{display:flex;align-items:center;gap:8px;height:34px;padding:0 10px;border-radius:4px}
.rs-inpage .box:focus-within{background:var(--rs-veil2)}

.rs-cardplay{all:unset;position:absolute;width:46px;height:46px;border-radius:23px;background:var(--rs-accent);display:flex;align-items:center;justify-content:center;opacity:0;transform:translateY(8px);transition:opacity .16s,transform .16s;box-shadow:0 8px 10px rgba(0,0,0,.35);cursor:pointer}
:hover>.rs-cardplay{opacity:1;transform:none}
.rs-cardplay:hover{transform:scale(1.05)!important}
`;

export function installCss() {
  if (document.getElementById('rs-css')) return;
  const el = document.createElement('style');
  el.id = 'rs-css';
  el.textContent = CSS;
  document.head.appendChild(el);
}
