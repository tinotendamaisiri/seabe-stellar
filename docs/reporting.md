# Reporting to Seabe

Every phone, computer, browser and assistant reports through one address. Seabe
finds the company behind each app, adds the devices together, and turns the
day's total into shares for the family.

## Reporting goes one way

Each source gets a key of its own. A family member makes it in the app and can
switch it off there. The source sends it with every report:

    Authorization: Bearer <key>

A key can report use for one person, and nothing else. The answer is a receipt.
It never says what the person used elsewhere, what is in the pot, what was
bought, or who is in the family. The key itself is locked, so a source can't
read those from it either.

| Kind of key | For | Can do |
| --- | --- | --- |
| `source` | A browser, an assistant, another site | Report use |
| `computer` | A person's own computer | Report use, and pay for tokens as they are used |
| `member` | A family member's own phone or browser | Sign in as that member, once opened as a link. It can't be used to report. |

## Sending a report

`POST /api/report`

```json
{
  "today": "2026-12-26",
  "date": "2026-12-25",
  "source": "browser",
  "apps": [
    { "app": "instagram.com", "minutes": "<base64>" },
    { "app": "Claude", "storeId": "com.anthropic.claude", "tokens": 18250 }
  ],
  "close": false
}
```

| Field | Meaning |
| --- | --- |
| `today` | The date where the person is. |
| `date` | The day the report is about, up to seven days back. |
| `source` | `computer`, `phone`, `browser`, `account` or `assistant`. See below. |
| `apps[].app` | The name of an app or tool, or a website's address **without the page**. Any app works. There is no list to be on. |
| `apps[].storeId` | A phone's or a Mac's own name for the app, if there is one. |
| `apps[].models` | The models that used the tokens, if they are known. |
| `apps[].minutes` | When the app was in front: 1,440 bits, one for each minute of the person's day, the lowest bit of each byte first. 180 bytes in base64. |
| `apps[].tokens` | Everything this device counted for the app that day, not what is new since the last report. |
| `paid` | A signed payment, if the device pays by the token. |
| `close` | `true` once the day is over, to turn it into shares. |

Send all of a device's tokens for one day in one report. Reports can be sent
again at any time, because a repeat changes nothing.

The answer is one JSON object per line:

- `{"type":"received"}`: the report arrived.
- `{"type":"moving","transfer":"..."}`: dollars are on their way between two
  blockchains. Post `{"transfer":"..."}` to `/api/arrive` every few seconds until
  that answers. An empty answer means they are still moving.
- `{"type":"stopped","reason":"..."}`: it didn't work. Send it again later.

## How a day is added up

**Minutes.** Seabe joins the minutes of every device. The Instagram app on a
phone and instagram.com on a laptop lead to the same company, and a minute on
both at once is the same minute, so it counts once. A device only marks a minute
if the app was in front for at least half of it.

**Tokens.** Tools on a computer write their own logs, which are not in anyone's
chat history, so `computer` always adds up. The rest can be views of the same
chats: the account holds them all, a browser and a phone each show some, and an
assistant counts the one it is in. The largest of those views counts:

    computer + max(account, browser + phone, assistant)

Time in an AI app doesn't count on top of the tokens counted there.

**Where the totals are kept.** In the contract on Stellar, under a fingerprint of
the person, the company and the day. The list of companies is kept there too,
locked so that only Seabe can read it. A report is one transaction. Numbers only
go up, and the contract pays for each minute and token once.

## Closing a day

Whoever comes first the next morning closes the day: the family's app when it is
opened, or a device that sends its last report with `close: true`. The agent then
turns everything every device reported into shares, up to the family's limits. A
device that reports late only adds what wasn't counted yet. A share whose market
is closed waits, and is bought the next time the day is closed.

## What never leaves the device

Pages, searches, messages and chats. A report holds names, minutes and numbers.
