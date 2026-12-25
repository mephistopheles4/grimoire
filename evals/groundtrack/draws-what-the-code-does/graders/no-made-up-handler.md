---
type: regex
match: not_contains
target: { source: file, path: scratch/refund.html }
---

\{(?=[^{}]*"goto"\s*:)[^{}]*"tag"\s*:\s*"(?:LedgerDown"|[^"]*(?:[Rr]isk|[Rr]eview))|\{(?=[^{}]*"k"\s*:\s*"uncaught")[^{}]*"tag"\s*:\s*"MailRejected"
