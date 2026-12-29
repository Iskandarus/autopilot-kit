// The styles of the page of a plan, light and dark by the device, with nothing loaded from anywhere.

export const STYLE = `
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--ink:#1b1f27;--soft:#5b6472;--line:#dfe3e9;--accent:#1f5fbf;--warn:#8a5200;--warnbg:#fff4de}
@media(prefers-color-scheme:dark){:root{--bg:#14171c;--card:#1d2129;--ink:#e8ebf0;--soft:#a0a9b8;--line:#313845;--accent:#85b4ff;--warn:#ffcb7a;--warnbg:#33291a}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}
main{max-width:720px;margin:0 auto;padding:24px 16px 56px}
.meta{color:var(--soft);font-size:14px;margin:0 0 6px}
h1{font-size:26px;line-height:1.25;margin:0 0 12px;text-wrap:balance}
h2{font-size:18px;margin:32px 0 10px}
h3{font-size:16px;margin:20px 0 0}
.lead{font-size:18px;margin:0}
.note{background:var(--warnbg);color:var(--warn);border-radius:10px;padding:12px 14px;margin:20px 0 0}
.note p{margin:0}
.note p+p{margin-top:8px}
details{background:var(--card);border:1px solid var(--line);border-radius:10px;margin:8px 0}
summary{cursor:pointer;padding:12px 14px;list-style-position:outside}
summary::marker{color:var(--soft)}
summary b{font-weight:600}
summary span{display:block;color:var(--soft);font-size:15px}
summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:10px}
.in{padding:0 14px 12px;border-top:1px solid var(--line)}
ul{margin:12px 0 0;padding-left:20px}
li{margin:6px 0}
code{font:14px/1.4 ui-monospace,Consolas,monospace;background:var(--bg);border-radius:4px;padding:1px 4px}
.paths{color:var(--warn);font-size:15px;margin:12px 0 0}
.text{white-space:pre-wrap;margin:12px 0 0}
`;
