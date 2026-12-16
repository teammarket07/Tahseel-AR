# Tahseel — API guide for ERP and accounting systems

Use this API to connect a company's ERP or accounting software to Tahseel.

- **Send in:** customers, invoices and payments. Customers and invoices appear in Tahseel automatically (invoices as drafts); payments wait until an accountant reviews and posts them.
- **Read out:** balances, overdue amounts, credit limits, available credit, risk levels, aging and write-offs.

The connection is optional. A company Administrator must switch it on in **Settings → Integrations → ERP connection**; while it is off, every request returns `403`.

## Base address and key
- **Base address:** `https://YOUR-PROJECT.supabase.co/functions/v1/api`. The exact address is shown in the app under Settings → Integrations → ERP connection.
- **Key:** an Administrator creates it on the same page. Send it with every request:
  ```
  Authorization: Bearer cr_live_xxxxxxxxxxxxxxxx
  ```
  (or the header `x-api-key: cr_live_...`). Each key belongs to one company and only reaches that company's data. Revoke a key at any time from the same page.

## Conventions
- JSON in, JSON out.
- **Amounts** are plain numbers in the company currency, for example `7.2` means 7.200 JOD.
- **Dates** use the format `YYYY-MM-DD`.
- **Customer references:** where a request asks for `customer`, you can send any of:
  - the Tahseel id (`C1001`)
  - your ERP id (`external_id`)
  - the customer's email
  - the customer's exact name
- POST endpoints accept one object or an array of up to 200 objects.

## Reading data
| Method | Path | Returns |
|---|---|---|
| GET | `/v1/summary` | Accounts receivable, overdue, allowance, number of open invoices |
| GET | `/v1/customers` | Every customer with `credit_limit`, `balance`, `overdue`, `available_credit`, `risk_level`, `risk_score`, `credit_blocked` |
| GET | `/v1/customers/{id}` | One customer, by Tahseel id or `external_id` |
| GET | `/v1/invoices` | Issued invoices with `total`, `balance` and `status`; add `?status=open` for unpaid ones only |
| GET | `/v1/aging` | Aging buckets (current, 1–30, 31–60, 61–90, over 90 days) per customer, with totals |
| GET | `/v1/writeoffs` | Approved write-offs with customer, date, amount, invoices and reason |
| GET | `/v1/inbox/{inbox_id}` | What happened to an item you sent: `Pending`, `Added`, `Linked`, `Draft created`, `Posted` or `Rejected` (with the reference or reason) |

Read responses include `generated_at`. The data is refreshed each time someone saves in Tahseel.

```bash
curl https://YOUR-PROJECT.supabase.co/functions/v1/api/v1/customers \
  -H "Authorization: Bearer cr_live_YOUR_KEY"
```

## Sending data
| Method | Path | Required fields | Optional fields |
|---|---|---|---|
| POST | `/v1/customers` | `name`, `email` | `external_id`, `name_ar`, `company`, `contact`, `phone`, `address`, `type`, `terms`, `credit_limit`, `discount_pct` |
| POST | `/v1/invoices` | `invoice_no`, `customer`, `invoice_date`, `lines[]` with `description`, `quantity`, `unit_price` | `due_date`, `tax_pct`, `discount_pct`, `description`, `unit_cost` on lines |
| POST | `/v1/payments` | `customer`, `amount`, `date` | `method`, `reference`, `invoices[]` with `invoice_no`, `amount` |

```bash
curl -X POST https://YOUR-PROJECT.supabase.co/functions/v1/api/v1/invoices \
  -H "Authorization: Bearer cr_live_YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"invoice_no":"ERP-1001","customer":"accounts@customer.com","invoice_date":"2026-12-16",
       "due_date":"2027-01-15","tax_pct":16,
       "lines":[{"description":"Soft drinks 24x330ml (carton)","quantity":50,"unit_price":7.2}]}'
```

Response (`202 Accepted`):
```json
{ "received": 1, "rejected": 0,
  "items": [ { "inbox_id": "inb-1797411955489-20347b3a", "status": "Pending" } ],
  "note": "Customers are added to Customers and invoices to Invoices as drafts automatically; payments wait until an accountant reviews and posts them. Poll GET /v1/inbox/{inbox_id} for the result or the rejection reason." }
```
Invalid items are reported one by one, for example `{"error": "invoice_date must be YYYY-MM-DD"}`, and are not stored.

## What happens after you send
| Item | What Tahseel does | Status you see |
|---|---|---|
| Customer | Adds it to Customers automatically, or links it to an existing customer with the same ERP id, email or name. A credit limit above the policy maximum becomes a request for approval. | `Added` or `Linked`, with the customer id |
| Invoice | Adds a draft to Invoices automatically (the next Tahseel invoice number; your number is kept as `external_no`). An accountant reviews the journal entry and issues it. Credit-limit checks apply. | `Draft created`, with the invoice number |
| Payment | Waits on the Payments page. An accountant reviews the journal entry and posts it, or rejects it with a reason. | `Pending`, then `Posted` with the payment number, or `Rejected` |

Items that can't be used (unknown customer, invoice number already received, invalid data) are `Rejected` with a reason.

Every step is written to the audit log.

## Errors
| Code | Meaning |
|---|---|
| `400` | Some items are invalid (details per item) |
| `401` | Key missing, invalid or revoked |
| `403` | The company has the ERP connection switched off |
| `404` | Unknown customer or sent item |
| `405` | Unsupported method or path |
| `500` | Unexpected error |
