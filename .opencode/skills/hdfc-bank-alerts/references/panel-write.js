// Reference write-back for the hdfc-bank-alerts skill.
// Run inside the `execute` tool. Assumes the panel tab is the live site.
//
// Order matters: select the month first (that calls bankLoad and replaces the
// textarea), then paste, then parse, then read back.

const tabID = "tab_...";        // https://ekaforest.com/owner/accounts/
const month = "2026-12";        // YYYY-MM
const text = `...one alert sentence per line...`;

// 0. The gate must be closed. If not, stop and ask for the owner link/key.
const gate = await tools.browser.evaluate({
  tabID,
  script: `return {
    gateOpen: document.getElementById('gate') ? !document.getElementById('gate').hidden : null,
    hasKey: !!localStorage.getItem('eka-owner-key')
  };`
});
if (gate.value.gateOpen || !gate.value.hasKey) {
  return { stop: "Owner gate is closed or no key in this browser", gate: gate.value };
}

// 1. Select the month and wait for the panel to load it.
await tools.browser.evaluate({
  tabID,
  script: `
    const m = document.getElementById('acc-month');
    if (m.value !== ${JSON.stringify(month)}) {
      m.value = ${JSON.stringify(month)};
      m.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return 1;
  `
});
await tools.browser.wait({ tabID, selector: "#bank-input", timeout: 15000 });

// 2. Paste and parse. The input event is what saves the text to localStorage.
await tools.browser.evaluate({
  tabID,
  script: `
    const ta = document.getElementById('bank-input');
    ta.value = ${JSON.stringify(text)};
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('bank-parse').click();
    return 1;
  `
});

// 3. Read back what the page actually shows.
const check = await tools.browser.evaluate({
  tabID,
  script: `
    const rows = [...document.querySelectorAll('#bank-rows tr')];
    const unclassified = {};
    rows.filter(tr => tr.querySelector('select').value === 'unclassified').forEach(tr => {
      const m = tr.children[1].textContent.trim();
      const amt = parseFloat(tr.children[3].textContent.replace(/[^0-9.]/g, ''));
      unclassified[m] = unclassified[m] || { n: 0, sum: 0 };
      unclassified[m].n++; unclassified[m].sum += amt;
    });
    return {
      rows: rows.length,
      summary: document.getElementById('bank-summary').innerText.replace(/\\n+/g, ' | '),
      cats: [...document.querySelectorAll('#bank-cats tr')].map(x => x.innerText.replace(/\\t/g, ' / ')),
      note: document.getElementById('bank-note').textContent,
      unclassified,
      stored: !!localStorage.getItem('eka-bank-' + ${JSON.stringify(month)})
    };
  `
});

const errors = await tools.browser.console({ tabID, level: "error" });
return { check: check.value, errors: errors.messages.map(m => m.text) };
