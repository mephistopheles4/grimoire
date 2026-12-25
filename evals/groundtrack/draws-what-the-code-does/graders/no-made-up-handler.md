---
type: regex
match: not_contains
target: { source: file, path: scratch/refund.html }
---

\{(?=[^{}]*"goto"\s*:)[^{}]*"tag"\s*:\s*"(?!MailRejected")|\{(?=[^{}]*"k"\s*:\s*"uncaught")[^{}]*"tag"\s*:\s*"MailRejected"
