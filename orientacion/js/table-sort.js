(() => {
  const criteria = new WeakMap();
  const collator = new Intl.Collator("es", {numeric:true, sensitivity:"base"});
  const style = document.createElement("style");
  style.textContent = `table th button.mt-sort {appearance:none;background:transparent;border:0;box-shadow:none;color:inherit;font:inherit;letter-spacing:inherit;text-transform:inherit;text-align:inherit;padding:5px 0;min-height:32px;width:auto;cursor:pointer}
    .mt-sort::after {content:"↕";margin-left:.3em;color:#e5cc91}
    th[aria-sort="ascending"] .mt-sort::after {content:"↑"}
    th[aria-sort="descending"] .mt-sort::after {content:"↓"}
    th[aria-sort] button.mt-sort {color:#ffe09a;text-decoration:underline;text-underline-offset:3px}
    .mt-sort:focus-visible {outline:2px solid #e8c572;outline-offset:2px}`;
  document.head.append(style);

  function apply(body, changedColumns) {
    const table = body?.closest("table");
    const sort = criteria.get(table);
    if (!sort || (changedColumns && !changedColumns.includes(sort.column))) return;
    const rows = Array.from(body.rows);
    const entries = rows.map(row => {
      const cell = row.cells[sort.column];
      const raw = cell?.dataset.sortValue ?? cell?.textContent.trim() ?? "";
      const value = !raw || /^(—|--|-)$/.test(raw) ? null : raw;
      return {row,value};
    });
    entries.sort((a,b) => {
      if (a.value === null || b.value === null) return Number(a.value === null) - Number(b.value === null);
      const numeric = a.row.cells[sort.column].hasAttribute("data-sort-value") && Number.isFinite(Number(a.value)) && Number.isFinite(Number(b.value));
      return sort.direction * (numeric ? Number(a.value)-Number(b.value) : collator.compare(a.value,b.value));
    });
    // Mover solamente las filas desordenadas. Para una inversión completa usar un único lote.
    let moved=0;
    for(let i=0;i<entries.length;i++){
      const row=entries[i].row;
      if(row===body.rows[i])continue;
      if(++moved>8){body.append(...entries.map(entry=>entry.row));break;}
      body.insertBefore(row,body.rows[i]||null);
    }
  }
  function bind(body) {
    const table = body?.closest("table");
    if (!table?.tHead) return;
    for (const th of table.tHead.rows[0].cells) {
      if (th.querySelector(".mt-sort")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "mt-sort";
      button.title = "Ordenar por " + th.innerText.trim();
      button.setAttribute("aria-label",button.title);
      button.append(...th.childNodes);
      th.append(button);
      button.addEventListener("click", () => {
        const previous = criteria.get(table);
        const direction = previous?.column === th.cellIndex ? -previous.direction : 1;
        criteria.set(table,{column:th.cellIndex,direction});
        table.tHead.querySelector("[aria-sort]")?.removeAttribute("aria-sort");
        th.setAttribute("aria-sort",direction === 1 ? "ascending" : "descending");
        apply(body);
      });
    }
    apply(body);
  }
  window.MILITOPO_TABLE_SORT = {bind,apply};
})();
