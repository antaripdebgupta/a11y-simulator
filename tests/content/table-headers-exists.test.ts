import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { detectTableHeadersExists } from '../../src/content/axe-runner';

describe('detectTableHeadersExists', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('should flag data tables (>1 row, >1 col) lacking th or header attributes', () => {
    const table = document.createElement('table');
    table.id = 'bad-table';
    const tr1 = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = 'A1';
    const td2 = document.createElement('td');
    td2.textContent = 'B1';
    tr1.appendChild(td1);
    tr1.appendChild(td2);

    const tr2 = document.createElement('tr');
    const td3 = document.createElement('td');
    td3.textContent = 'A2';
    const td4 = document.createElement('td');
    td4.textContent = 'B2';
    tr2.appendChild(td3);
    tr2.appendChild(td4);

    table.appendChild(tr1);
    table.appendChild(tr2);
    container.appendChild(table);

    const result = detectTableHeadersExists();
    expect(result).not.toBeNull();
    expect(result?.id).toBe('table-headers-exists');
    expect(result?.nodes).toHaveLength(1);
    expect(result?.nodes?.[0]?.target?.[0]).toBe('table#bad-table');
  });

  it('should pass tables with <th> elements', () => {
    const table = document.createElement('table');
    const tr1 = document.createElement('tr');
    const th1 = document.createElement('th');
    th1.textContent = 'Header 1';
    const th2 = document.createElement('th');
    th2.textContent = 'Header 2';
    tr1.appendChild(th1);
    tr1.appendChild(th2);

    const tr2 = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = 'Data 1';
    const td2 = document.createElement('td');
    td2.textContent = 'Data 2';
    tr2.appendChild(td1);
    tr2.appendChild(td2);

    table.appendChild(tr1);
    table.appendChild(tr2);
    container.appendChild(table);

    const result = detectTableHeadersExists();
    expect(result).toBeNull();
  });

  it('should ignore layout tables with role="presentation"', () => {
    const table = document.createElement('table');
    table.setAttribute('role', 'presentation');
    const tr1 = document.createElement('tr');
    const td1 = document.createElement('td');
    td1.textContent = 'A1';
    const td2 = document.createElement('td');
    td2.textContent = 'B1';
    tr1.appendChild(td1);
    tr1.appendChild(td2);

    const tr2 = document.createElement('tr');
    const td3 = document.createElement('td');
    td3.textContent = 'A2';
    const td4 = document.createElement('td');
    td4.textContent = 'B2';
    tr2.appendChild(td3);
    tr2.appendChild(td4);

    table.appendChild(tr1);
    table.appendChild(tr2);
    container.appendChild(table);

    const result = detectTableHeadersExists();
    expect(result).toBeNull();
  });
});
