import type { ReactNode } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { Badge } from '#/components/Badge'
import { Kicker } from '#/components/Kicker'
import { PlayerStatusRow } from '#/components/PlayerStatusRow'
import { PracticeGrid } from '#/components/PracticeGrid'
import { SectionHeader } from '#/components/SectionHeader'
import { StatTile } from '#/components/StatTile'
import { StoryLink } from '#/components/StoryLink'
import { Ticker } from '#/components/Ticker'
import { WatchCard } from '#/components/WatchCard'
import { Wordmark } from '#/components/Wordmark'
import { copy } from '#/lib/copy'
import { formatKickoff, formatNumber, formatRecord, formatSigned, formatStamp } from '#/lib/format'
import * as s from './-styleguide-sample'

export const Route = createFileRoute('/styleguide')({
  head: () => ({
    meta: [
      { title: `${copy.styleguide.title} · ${copy.site.name}` },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: Styleguide,
})

const sg = copy.styleguide

function Block({ title, kicker, children }: { title: string; kicker?: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionHeader title={title} kicker={kicker} />
      {children}
    </section>
  )
}

function Styleguide() {
  return (
    <>
      <Ticker
        items={[
          sg.tickerRecord(formatRecord(s.record)),
          sg.tickerNext(formatKickoff(s.nextKickoff)),
          sg.tickerLast,
        ]}
      />
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <Wordmark tone="dark" />
          <Badge tone="navy">{formatRecord(s.record)}</Badge>
        </div>
        <p className="bg-chip px-4 py-2 text-center text-xs text-muted">{copy.site.disclaimer}</p>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-16">
        <div className="mt-8">
          <Kicker>{sg.title}</Kicker>
          <h1 className="mt-2 max-w-3xl font-display text-3xl leading-tight text-navy sm:text-4xl">{sg.intro}</h1>
        </div>

        <Block title={sg.kickers} kicker="C2">
          <div className="grid gap-px bg-line sm:grid-cols-2">
            <div className="space-y-2 bg-card px-4 py-3">
              <Kicker tone="red">{sg.sampleRed}</Kicker>
              <Kicker tone="muted">{sg.sampleMuted}</Kicker>
            </div>
            <div className="space-y-2 bg-navy px-4 py-3">
              <Kicker tone="red-on-navy">{sg.sampleRedOnNavy}</Kicker>
              <Kicker tone="on-navy">{sg.sampleOnNavy}</Kicker>
            </div>
          </div>
        </Block>

        <Block title={sg.badges} kicker="C10">
          <div className="flex flex-wrap gap-2">
            <Badge tone="navy">{formatRecord(s.record)}</Badge>
            <Badge tone="chip">{s.networks.prime}</Badge>
            <Badge tone="card">{s.networks.cbs}</Badge>
            <Badge tone="red">{sg.sampleLive}</Badge>
          </div>
        </Block>

        <Block title={sg.stories} kicker={copy.stories.opensOnSource}>
          <div className="grid gap-8 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <StoryLink story={s.leadStory} size="lead" kicker={copy.topics.game} level={2} />
            </div>
            <StoryLink story={s.cardStory} size="card" kicker={copy.topics.injury} />
          </div>
          <ul className="mt-8 grid gap-6 border-t border-line pt-6 sm:grid-cols-2">
            <li>
              <StoryLink story={s.rowStory} size="row" kicker={copy.topics.trade} />
            </li>
            <li>
              <Kicker tone="muted">{sg.hostileNote}</Kicker>
              <StoryLink story={s.hostileStory} size="row" />
            </li>
            <li>
              <Kicker tone="muted">{sg.badLinkNote}</Kicker>
              <StoryLink story={s.badLinkStory} size="row" />
            </li>
          </ul>
        </Block>

        <Block title={sg.watch} kicker={copy.watch.regionalNote}>
          <div className="grid gap-px bg-line sm:grid-cols-2 lg:grid-cols-4">
            <WatchCard
              variant="next" week={10} opponent={s.teams.wsh} home kickoff={s.nextKickoff} dateLocked
              window={sg.sampleWindowThu} channel={s.networks.prime} rest={sg.sampleRestShort}
            />
            <WatchCard
              variant="upcoming" week={1} opponent={s.teams.dal} home kickoff={s.septemberKickoff} dateLocked
              window={sg.sampleWindowSun} channel={s.networks.nbc}
            />
            <WatchCard variant="upcoming" week={17} opponent={s.teams.phi} home={false} dateLocked={false} />
            <WatchCard variant="bye" week={8} />
          </div>
        </Block>

        <Block title={sg.stats} kicker="C6">
          <div className="grid gap-px bg-line sm:grid-cols-3">
            <StatTile tone="navy" label={sg.sampleRecordLabel} value={formatRecord(s.record)} sub={sg.samplePlace} />
            <StatTile label={sg.sampleNextLabel} value={copy.watch.vs(s.teams.wshAbbr)} sub={formatKickoff(s.nextKickoff)} />
            <StatTile label={sg.sampleLastLabel} value={s.lastScore} sub={sg.sampleLastSub} />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-px bg-line sm:grid-cols-3 lg:grid-cols-6">
            <StatTile label={copy.teamSheet.pointsPerGame} value={formatNumber(s.rates.pointsPerGame, 1)} />
            <StatTile label={copy.teamSheet.passYards} value={formatNumber(s.rates.passYards)} />
            <StatTile label={copy.teamSheet.rushYards} value={formatNumber(s.rates.rushYards)} />
            <StatTile label={copy.teamSheet.takeaways} value={formatNumber(s.rates.takeaways)} />
            <StatTile label={copy.teamSheet.sacks} value={formatNumber(s.rates.sacks)} />
            <StatTile label={copy.teamSheet.turnoverMargin} value={formatSigned(s.rates.turnoverMargin)} />
          </div>
        </Block>

        <Block title={copy.practice.title} kicker="C5">
          <PracticeGrid report={s.practice} />
          <div className="mt-6">
            <PracticeGrid report={{ days: ['Wed', 'Thu', 'Fri'], rows: [], reserve: [] }} />
          </div>
        </Block>

        <Block title={sg.statusRows} kicker="C7">
          <ul className="space-y-2">
            {s.statusRows.map((p) => (
              <PlayerStatusRow key={p.name} {...p} />
            ))}
          </ul>
        </Block>

        <Block title={sg.formats} kicker="C11">
          <dl className="grid gap-px bg-line sm:grid-cols-2">
            {[
              [sg.fmtKickoffDec, formatKickoff(s.nextKickoff)],
              [sg.fmtKickoffSep, formatKickoff(s.septemberKickoff)],
              [sg.fmtStamp, formatStamp(s.stamp)],
              [sg.fmtRecord, `${formatRecord(s.record)} · ${formatRecord({ w: 5, l: 2, t: 0 })}`],
            ].map(([k, v]) => (
              <div key={k} className="bg-card px-4 py-3">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</dt>
                <dd className="font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Block>
      </main>

      <footer className="bg-navy text-on-navy">
        <div className="mx-auto max-w-6xl space-y-4 px-4 py-8">
          <Wordmark tone="light" />
          <p className="max-w-3xl text-sm text-on-navy/80">{copy.site.footerNote}</p>
        </div>
      </footer>
    </>
  )
}
