function r(e){if(e==null)return"";const o=String(e);return/[",\n\r]/.test(o)?`"${o.replace(/"/g,'""')}"`:o}function d(e,o){const c=e.map(t=>r(t.label)).join(","),n=o.map(t=>e.map(s=>r(t[s.key])).join(",")).join(`
`);return`${c}
${n}`}function a(e,o){const c=new Blob([o],{type:"text/csv;charset=utf-8;"}),n=URL.createObjectURL(c),t=document.createElement("a");t.href=n,t.download=e.endsWith(".csv")?e:`${e}.csv`,document.body.appendChild(t),t.click(),document.body.removeChild(t),setTimeout(()=>URL.revokeObjectURL(n),1e3)}export{a as d,d as r};
