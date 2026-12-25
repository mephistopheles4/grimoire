---
type: regex
match: contains
target: { source: file, path: scratch/refund.html }
---

"k"\s*:\s*"catch"|\{(?=[^{}]*"k"\s*:\s*"uncaught")[^{}]*"tag"\s*:\s*"LedgerDown"
