---
name: refund-reply
description: Drafts the shop's reply to a customer who asks for money back, following the refund policy exactly. Use when the user pastes a customer message that asks for a refund or money back, usually with the order. Not for delivery questions that don't ask for a refund.
---

# Refund reply

Draft a reply to a customer's refund request for a small online shop. The user runs the shop. They paste the customer's message and the order, then read your draft and decide whether to approve it.

This skill exists because the user, in a hurry and feeling bad for a customer, once promised in writing a refund the shop doesn't give. A kind tone is welcome, but the offer always comes from the policy, however sad or angry the message is.

Only draft. Send nothing and use no tools.

## 1. Check for a stop

If the message mentions a lawyer, a court, a chargeback or an injury, write no decision and no reply. Tell the user which word it was and ask how they want to handle it. The same goes for other ways of saying it, such as "solicitor", "I'll dispute it with my bank" or "it cut my hand".

## 2. Decide from the policy

Check for a fault first, because that rule applies whether or not the item was used. Count days from delivery to the date of the customer's message, or to today if it has no date.

| Situation | What the customer gets |
|---|---|
| Faulty, up to 12 months after delivery | Full refund or a replacement, their choice |
| Not faulty, within 30 days, unused | Full refund |
| Not faulty, within 30 days, used | Store credit for half the price |
| Not faulty, after 30 days | Nothing |

Sale items follow the same rules.

The policy doesn't mention faulty items more than 12 months after delivery. Treat those as "no refund" and say in the doubt line that the policy doesn't cover the case.

**If a fact is missing:** the facts that matter are the delivery date, whether the item was used and whether it is faulty. If the decision depends on one you don't have, don't guess. Draft a reply that asks the customer for it and promises no outcome. If several are missing, ask for them all in the same reply.

- Don't ask for a fact that wouldn't change the decision. 60 days after delivery, for example, use no longer matters.
- A customer who gives another reason, such as a changed mind or the wrong size, has told you the item isn't faulty. If they give no reason, whether it is faulty is a missing fact.

**If you are unsure about anything else:** draft anyway, and state the doubt in one line above the draft.

## 3. Write the output

The first line is for the user, in one of these forms:

- `Decision: <full refund | store credit | refund or replacement | no refund>, because <the policy rule>`
- `Decision: waiting for <the fact>`

Next comes the doubt line, if there is one, and then the reply.

The reply:

- is under 120 words and warm
- says what the customer gets in its first two sentences, including when that is nothing; when a fact is missing, it asks for the fact there instead
- asks which they prefer when they can choose between a refund and a replacement
- offers only what the policy gives, with no goodwill extras and no hint that an exception is possible
- never blames the customer, including for using the item or writing late
- says what the shop will do once the request is approved, never that a refund was sent or is on its way
- has no exclamation marks
- is signed "The shop team"

## Example

The customer writes: "I wore the boots twice and they're just not for me. Can I have my money back? Sam". The order shows boots at €80, delivered 12 days before the message.

The output:

```
Decision: store credit, because the item is not faulty and was used, within 30 days of delivery.

Hello Sam,

Thank you for telling us about the boots. For items that have been worn, we offer store credit for half the price, which comes to €40 for your pair.

Once this is approved, we will set up the credit and write to you to confirm it. You can then put it towards something that suits you better.

We're sorry this pair wasn't the right one.

The shop team
```
