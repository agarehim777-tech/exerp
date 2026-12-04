// The repository is public, so GitHub Actions logs are public too. The nightly operational audit printed the
// tenant id and every issue's detail (order and contract numbers, cash references and descriptions) there.
// These helpers keep only counts per issue kind; the details stay in the app (and erp_reconciliation_reports).

const countBy = (items, key) => {
  const counts = {};
  for (const item of items || []) {
    const name = String(item?.[key] || 'unknown');
    counts[name] = (counts[name] || 0) + 1;
  }
  return counts;
};

/** @param {{ summary?: Record<string, unknown>, issues?: Array<Record<string, unknown>> }} report */
export function publicHealthSummary(report) {
  const summary = report?.summary || {};
  return {
    healthy: Boolean(summary.healthy),
    total: Number(summary.total || 0),
    critical: Number(summary.critical || 0),
    warnings: Number(summary.warnings || 0),
    issueKinds: countBy(report?.issues, 'title'),
  };
}

/** @param {{ critical_count?: unknown, issues?: Array<Record<string, unknown>> }} scan */
export function publicScanSummary(scan) {
  return {
    criticalCount: Number(scan?.critical_count || 0),
    issueKinds: countBy(scan?.issues, 'type'),
  };
}
