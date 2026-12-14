// Reference loop for the hdfc-bank-alerts skill.
// Run inside the `execute` tool. Replace MONTH / NEXT_MONTH and the tab id.
//
// Returns the cleaned transaction sentences plus counts, so the caller can
// sanity-check before writing anything into the panel.

const gmail = "tab_..."; // the signed-in mail.google.com tab
const MONTH = "2026-12";
const NEXT_MONTH = "2027-01";

const q = encodeURIComponent(
  'label:"bank/hdfc bank alerts" after:' + MONTH.replace("-", "/") + "/01 before:" +
  NEXT_MONTH.replace("-", "/") + "/01"
);
await tools.browser.navigate({
  tabID: gmail,
  url: "https://mail.google.com/mail/u/0/#search/" + q
});
await tools.browser.wait({ tabID: gmail, delayMs: 3500 });

// Reads every message body in the open thread and cuts one sentence per alert.
const extractScript = `
  const out = [];
  document.querySelectorAll('div.a3s').forEach(m => {
    const txt = m.innerText.replace(/\\s+/g, ' ');
    let i = -1;
    while ((i = txt.indexOf('Rs.', i + 1)) >= 0) {
      let s = txt.slice(i, i + 220);
      const a = s.match(/\\son\\s+\\d{1,2}-\\d{1,2}-\\d{2}/);
      const b = s.match(/Date:\\s*\\d{1,2}-\\d{1,2}-\\d{2}/);
      if (a && (!b || a.index < b.index)) s = s.slice(0, a.index + a[0].length);
      else if (b) s = s.slice(0, b.index + b[0].length);
      else s = s.slice(0, 120);
      out.push(s.replace(/\\s+/g, ' ').trim());
    }
  });
  // Keep only real transactions: amount + direction + date.
  return out.filter(s => /\\d{1,2}-\\d{1,2}-\\d{2}/.test(s) && /\\b(?:debited|credited)\\b/i.test(s));
`;

// Count only VISIBLE rows. Gmail keeps a hidden stale copy of the list.
const rows = await tools.browser.evaluate({
  tabID: gmail,
  script: `return [...document.querySelectorAll('tr.zA')].filter(tr => tr.offsetParent !== null).length;`
});
const n = rows.value;

const all = [];
for (let i = 0; i < n; i++) {
  await tools.browser.evaluate({
    tabID: gmail,
    script: `
      const rows = [...document.querySelectorAll('tr.zA')].filter(tr => tr.offsetParent !== null);
      rows[${i}] && rows[${i}].click();
      return 1;
    `
  });
  await tools.browser.wait({ tabID: gmail, delayMs: 1500 });
  const got = await tools.browser.evaluate({ tabID: gmail, script: extractScript });
  (got.value || []).forEach(s => all.push(s));
  await tools.browser.evaluate({ tabID: gmail, script: `history.back(); return 1;` });
  await tools.browser.wait({ tabID: gmail, delayMs: 1200 });
}

const uniq = [...new Set(all)];
return { threads: n, collected: all.length, unique: uniq.length, text: uniq.join("\n") };
