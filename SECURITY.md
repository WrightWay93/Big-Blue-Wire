# Security policy

Big Blue Wire is an unofficial, non-commercial Giants news desk. It has no accounts and stores nothing about readers on the server.

## Reporting a vulnerability

Please report security problems privately through GitHub's private vulnerability reporting:

1. Open this repository's **Security** tab.
2. Choose **Report a vulnerability**.

Please don't open a public issue, pull request or discussion for a security problem. A report is acknowledged within 7 days.

## In scope

- The desk's Worker and its public endpoints (`/api/*`, `/calendar.ics`) on production and on Preview URLs
- Rendering of feed text and links (script injection, unsafe links)
- Leaks of reader data (for example, a ZIP code showing up in a URL or a log)
- Leaked secrets or tokens in this repository

## Out of scope

- The upstream sources themselves (ESPN, outlet feeds, Open-Meteo, Zippopotam.us). Report those to their owners
- Denial-of-service through sheer volume, and automated scanner output without a working proof of concept

## Outlets and takedowns

If you run one of the outlets the desk reads and want your feed paused or a title removed, use the same private report (or open a regular issue for a non-security request). Pausing a feed takes one config change, and it's done promptly.
