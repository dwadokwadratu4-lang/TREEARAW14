import React, { useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Flame,
  Info,
  Skull,
  X,
} from 'lucide-react';
import {
  CHANNEL_GROUP_ORDER,
  CHANNEL_GROUPS,
  CHANNEL_ORDER,
  CHANNELS,
  ChannelGroupId,
  ChannelId,
  SoilControls,
  TelemetryState,
} from '../types/telemetry';

interface TelemetryHudProps {
  open: boolean;
  onClose: () => void;
  telemetry: TelemetryState;
  soil: SoilControls;
  selectedChannel: ChannelId | null;
  onSelectChannel: (id: ChannelId) => void;
  onChangeSoil: (patch: Partial<SoilControls>) => void;
  onToggleDrought: () => void;
  onApplyHealthyReset: () => void;
}

function formatChannelReading(
  id: ChannelId,
  telemetry: TelemetryState,
  soil: SoilControls
): { value: string; extraSub?: string; attackBadge?: number } {
  switch (id) {
    case 'twd_pnia':
      return {
        value: `${telemetry.dendroValueUm >= 0 ? '+' : ''}${telemetry.dendroValueUm.toFixed(1)} µm`,
        extraSub: `Ampl. ±${telemetry.dendroAmplitudeUm.toFixed(1)} µm · Prognoza AI: ${telemetry.predictedDendroUm >= 0 ? '+' : ''}${telemetry.predictedDendroUm.toFixed(1)} µm`,
      };
    case 'dendrometr_korzenia':
      return {
        value: `${telemetry.rootDendroUm >= 0 ? '+' : ''}${telemetry.rootDendroUm.toFixed(1)} µm`,
        extraSub: `Ampl. ±${telemetry.rootDendroAmplitudeUm.toFixed(1)} µm`,
      };
    case 'biopotencjal':
      return {
        value: `${telemetry.biopotentialMv >= 0 ? '+' : ''}${telemetry.biopotentialMv.toFixed(1)} mV`,
      };
    case 'bioimpedancja':
      return {
        value: `${telemetry.bioImpedanceKOhm.toFixed(1)} kΩ`,
      };
    case 'kawitacja':
      return {
        value: `${Math.round(telemetry.cavitationClicksPerH)} klik/h`,
      };
    case 'vwc_10':
      return {
        value: `${soil.soilMoisture10.toFixed(0)} %`,
        extraSub: `Temp. 10 cm: ${soil.soilTemp10.toFixed(1)} °C`,
      };
    case 'vwc_60':
      return {
        value: `${soil.soilMoisture60.toFixed(0)} %`,
        extraSub: `Temp. 60 cm: ${soil.soilTemp60.toFixed(1)} °C · Δ10-60: ${(soil.soilMoisture10 - soil.soilMoisture60).toFixed(0)}%`,
      };
    case 'tensiometr':
      return {
        value: `${telemetry.soilTensiometerKPa.toFixed(0)} kPa`,
        extraSub:
          telemetry.soilTensiometerKPa <= -80
            ? 'Przekroczony próg graniczny -80 kPa!'
            : 'Próg graniczny: -80 kPa',
      };
    case 'temp_kory':
      return {
        value: `${telemetry.barkTemp1Sunny.toFixed(1)} / ${telemetry.barkTemp2Shaded.toFixed(1)} °C`,
        extraSub: `Pień S / N · ΔT ${(telemetry.barkTemp1Sunny - telemetry.barkTemp2Shaded).toFixed(1)} °C`,
      };
    case 'vpd':
      return {
        value: `${telemetry.vpdKpa.toFixed(2)} kPa`,
        extraSub: `Powietrze: ${telemetry.airTemp5m.toFixed(1)} °C · ${telemetry.airHumidity5m.toFixed(0)}% RH`,
      };
    case 'opad_podkoronowy':
      return {
        value: `${telemetry.throughfallMm.toFixed(1)} mm`,
      };
    case 'voc_glebowy':
      return {
        value: `${Math.round(telemetry.soilVocPpm)} ppm`,
      };
    case 'suma_temp':
      return {
        value: `${telemetry.effectiveTempSumDD.toFixed(0)} °D`,
        extraSub:
          telemetry.effectiveTempSumDD >= 520
            ? 'Aktywne okno rójki kornika!'
            : 'Próg okna rójki: ~520 °D',
      };
    case 'pulapka_feromonowa':
      return {
        value: `${telemetry.beetleTrapCount} szt./tydz.`,
        attackBadge: telemetry.beetleAttackProbPct,
      };
  }
}

export const TelemetryHud: React.FC<TelemetryHudProps> = ({
  open,
  onClose,
  telemetry,
  soil,
  selectedChannel,
  onSelectChannel,
  onChangeSoil,
  onToggleDrought,
  onApplyHealthyReset,
}) => {
  const [hoveredChannel, setHoveredChannel] = useState<ChannelId | null>(null);
  const [activeGroupFilter, setActiveGroupFilter] = useState<
    ChannelGroupId | 'all'
  >('all');

  if (!open) return null;

  const stressPct = Math.min(100, (telemetry.stressHours / 72) * 100);
  const inspectedChannel = hoveredChannel ?? selectedChannel;

  const statusMeta =
    telemetry.treeState === 'DOBRY'
      ? {
          label: 'DOBRY',
          badgeBg: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
          barColor: 'bg-emerald-500',
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />,
        }
      : telemetry.treeState === 'ZŁY'
        ? {
            label: 'ZŁY',
            badgeBg: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
            barColor: 'bg-amber-500',
            icon: <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />,
          }
        : {
            label: 'FATALNY · ŚMIERĆ DRZEWA',
            badgeBg: 'bg-rose-600/20 border-rose-500/50 text-rose-300',
            barColor: 'bg-rose-500',
            icon: <Skull className="w-5 h-5 text-rose-400 shrink-0" />,
          };

  const groupsToRender =
    activeGroupFilter === 'all' ? CHANNEL_GROUP_ORDER : [activeGroupFilter];

  return (
    <aside
      aria-label="Panel Telemetria i sterowanie"
      className="fixed z-20 right-3 top-14 bottom-20 w-[430px] max-w-[calc(100vw-24px)] rounded-xl border border-white/12 bg-[#0b110f]/94 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Nagłówek panelu */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 shrink-0">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            Telemetria i sterowanie stanem drzewa
          </h2>
          <p className="text-[11px] text-slate-400">
            ESP32S3R8N16 · 14 kanałów badawczych · Suwaki gleby i susza
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Zwiń panel Telemetria"
          className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Pasek statusu + TRYB: SUSZA */}
      <div className="px-3.5 pt-3 pb-2.5 border-b border-white/10 space-y-2.5 shrink-0">
        <div className={`rounded-lg border p-2.5 ${statusMeta.badgeBg}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {statusMeta.icon}
              <div className="min-w-0">
                <div className="text-[10px] text-slate-300/85">
                  Stan zdrowia świerka
                </div>
                <div className="text-sm font-bold tracking-tight truncate">
                  {statusMeta.label}
                </div>
              </div>
            </div>
            <div className="font-mono-tabular text-lg font-bold shrink-0">
              {telemetry.health.toFixed(0)}%
            </div>
          </div>

          <div className="w-full h-1.5 bg-black/35 rounded-full overflow-hidden mt-2">
            <div
              className={`h-full transition-all duration-200 ${statusMeta.barColor}`}
              style={{ width: `${telemetry.health}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] mt-1.5">
            <span className="text-slate-300">
              Ciągły stres (kornik ≥ 72 h) · P(atak):{' '}
              <strong className="text-white">
                {telemetry.beetleAttackProbPct.toFixed(0)}%
              </strong>
            </span>
            <span className="font-mono-tabular font-semibold text-slate-100">
              {telemetry.stressHours.toFixed(1)} / 72.0 h
            </span>
          </div>
          <div className="w-full h-1 bg-black/40 rounded-full overflow-hidden mt-1">
            <div
              className={`h-full transition-all duration-200 ${
                telemetry.beetleInfestation
                  ? 'bg-rose-500'
                  : stressPct > 65
                    ? 'bg-amber-400'
                    : 'bg-sky-400'
              }`}
              style={{ width: `${stressPct}%` }}
            />
          </div>

          {telemetry.beetleInfestation && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rose-200 font-medium">
              <Bug className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>Inwazja kornika drukarza na pniu!</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleDrought}
            className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
              telemetry.droughtMode
                ? 'bg-gradient-to-r from-red-600 to-orange-500 border-orange-300 text-white shadow-lg shadow-orange-950/50'
                : 'bg-gradient-to-r from-red-600/20 to-orange-500/20 border-orange-500/50 text-orange-200 hover:from-red-600/35 hover:to-orange-500/35'
            }`}
          >
            <Flame className="w-4 h-4 shrink-0" />
            <span>
              TRYB: SUSZA {telemetry.droughtMode ? '(WŁĄCZONY)' : '(WYŁĄCZONY)'}
            </span>
          </button>

          <button
            type="button"
            onClick={onApplyHealthyReset}
            className="px-2.5 py-2 rounded-lg border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            title="Przywróć optymalne warunki glebowe"
          >
            Optimum
          </button>
        </div>
      </div>

      {/* Przewijana zawartość: Suwaki gleby + 14 kanałów pogrupowanych w 3 grupy */}
      <div className="flex-1 overflow-y-auto hud-scroll p-3.5 space-y-3.5">
        <section className="rounded-lg border border-white/10 bg-[#070c0a]/85 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              Suwaki warunków glebowych (10 cm / 60 cm)
            </h3>
            <span className="text-[10px] text-slate-400">
              Kaskada z wyprzedzeniem
            </span>
          </div>

          <SoilSlidersBlock
            soil={soil}
            onChangeSoil={onChangeSoil}
            onSelectChannel={onSelectChannel}
          />
        </section>

        {/* Podgląd znaczenia diagnostycznego po kliknięciu/najechaniu */}
        {inspectedChannel && (
          <section
            className="rounded-lg border p-2.5 space-y-1 bg-[#070c0a]/95"
            style={{ borderColor: `${CHANNELS[inspectedChannel].color}66` }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Info
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: CHANNELS[inspectedChannel].color }}
                />
                <span className="text-[11px] font-bold text-white truncate">
                  Kanał {CHANNELS[inspectedChannel].number}:{' '}
                  {CHANNELS[inspectedChannel].label}
                </span>
              </div>
              <span
                className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border shrink-0 ${
                  CHANNEL_GROUPS[CHANNELS[inspectedChannel].group].badgeClass
                }`}
              >
                {CHANNEL_GROUPS[CHANNELS[inspectedChannel].group].shortLabel}
              </span>
            </div>
            <div className="text-[11px] font-semibold text-emerald-300">
              Znaczenie diagnostyczne:{' '}
              {CHANNELS[inspectedChannel].diagnosticMeaning}
            </div>
            <p className="text-[10px] text-slate-300 leading-snug">
              {CHANNELS[inspectedChannel].description} Lokalizacja:{' '}
              {CHANNELS[inspectedChannel].sensorLocation}.
            </p>
          </section>
        )}

        <section className="rounded-lg border border-white/10 bg-[#070c0a]/85 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              14 kanałów badawczych (kliknij, aby podświetlić w 3D)
            </h3>
          </div>

          {/* Filtr grup: Wszystkie / Bezpośrednie / Pośrednie / Kontekstowe */}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setActiveGroupFilter('all')}
              className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                activeGroupFilter === 'all'
                  ? 'bg-white/18 border-white/35 text-white'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
              }`}
            >
              Wszystkie (14)
            </button>
            {CHANNEL_GROUP_ORDER.map((gid) => {
              const g = CHANNEL_GROUPS[gid];
              const count = CHANNEL_ORDER.filter(
                (cid) => CHANNELS[cid].group === gid
              ).length;
              return (
                <button
                  key={gid}
                  type="button"
                  onClick={() => setActiveGroupFilter(gid)}
                  className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                    activeGroupFilter === gid
                      ? g.badgeClass
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          {groupsToRender.map((gid) => {
            const gMeta = CHANNEL_GROUPS[gid];
            const groupChannels = CHANNEL_ORDER.filter(
              (cid) => CHANNELS[cid].group === gid
            );

            return (
              <div key={gid} className="space-y-1.5">
                <div className="flex items-center justify-between pt-1 pb-0.5 border-b border-white/10">
                  <span className="text-[10px] font-bold tracking-wider uppercase text-slate-300">
                    {gMeta.code}: {gMeta.label}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {gMeta.subtitle}
                  </span>
                </div>

                {groupChannels.map((cid) => {
                  const reading = formatChannelReading(cid, telemetry, soil);
                  return (
                    <ChannelRow
                      key={cid}
                      id={cid}
                      value={reading.value}
                      extraSub={reading.extraSub}
                      attackBadge={reading.attackBadge}
                      active={selectedChannel === cid}
                      onHover={(hovered) =>
                        setHoveredChannel(hovered ? cid : null)
                      }
                      onClick={() => onSelectChannel(cid)}
                    />
                  );
                })}
              </div>
            );
          })}
        </section>
      </div>
    </aside>
  );
};

const SoilSlidersBlock: React.FC<{
  soil: SoilControls;
  onChangeSoil: (patch: Partial<SoilControls>) => void;
  onSelectChannel: (id: ChannelId) => void;
}> = ({ soil, onChangeSoil, onSelectChannel }) => (
  <div className="space-y-2.5">
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <button
          type="button"
          onClick={() => onSelectChannel('vwc_10')}
          className="text-amber-400 hover:underline cursor-pointer"
        >
          Temperatura gleby nr 3 (10 cm)
        </button>
        <span className="font-mono-tabular font-semibold text-white">
          {soil.soilTemp10.toFixed(1)} °C
        </span>
      </div>
      <input
        type="range"
        min={5}
        max={45}
        step={0.5}
        value={soil.soilTemp10}
        onChange={(e) => onChangeSoil({ soilTemp10: Number(e.target.value) })}
        className="telemetry-slider"
      />
    </div>

    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <button
          type="button"
          onClick={() => onSelectChannel('vwc_60')}
          className="text-amber-400 hover:underline cursor-pointer"
        >
          Temperatura gleby nr 4 (60 cm)
        </button>
        <span className="font-mono-tabular font-semibold text-white">
          {soil.soilTemp60.toFixed(1)} °C
        </span>
      </div>
      <input
        type="range"
        min={5}
        max={40}
        step={0.5}
        value={soil.soilTemp60}
        onChange={(e) => onChangeSoil({ soilTemp60: Number(e.target.value) })}
        className="telemetry-slider"
      />
    </div>

    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <button
          type="button"
          onClick={() => onSelectChannel('vwc_10')}
          className="text-cyan-300 hover:underline cursor-pointer"
        >
          VWC / Wilgotność gleby nr 1 (10 cm)
        </button>
        <span className="font-mono-tabular font-semibold text-white">
          {soil.soilMoisture10.toFixed(0)} %
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={soil.soilMoisture10}
        onChange={(e) =>
          onChangeSoil({ soilMoisture10: Number(e.target.value) })
        }
        className="telemetry-slider"
      />
    </div>

    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <button
          type="button"
          onClick={() => onSelectChannel('vwc_60')}
          className="text-blue-300 hover:underline cursor-pointer"
        >
          VWC / Wilgotność gleby nr 2 (60 cm)
        </button>
        <span className="font-mono-tabular font-semibold text-white">
          {soil.soilMoisture60.toFixed(0)} %
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={soil.soilMoisture60}
        onChange={(e) =>
          onChangeSoil({ soilMoisture60: Number(e.target.value) })
        }
        className="telemetry-slider"
      />
    </div>
  </div>
);

const ChannelRow: React.FC<{
  id: ChannelId;
  value: string;
  extraSub?: string;
  attackBadge?: number;
  active: boolean;
  onHover: (hovered: boolean) => void;
  onClick: () => void;
}> = ({ id, value, extraSub, attackBadge, active, onHover, onClick }) => {
  const meta = CHANNELS[id];
  const group = CHANNEL_GROUPS[meta.group];

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      title={`${meta.label} (${group.shortLabel}): ${meta.diagnosticMeaning} — ${meta.description}`}
      className={`w-full text-left rounded-md border p-2 transition-colors cursor-pointer ${
        active
          ? 'bg-white/14 border-white/35'
          : 'bg-white/5 border-white/8 hover:bg-white/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ backgroundColor: meta.color }}
          />
          <span className="text-[11px] font-semibold text-white truncate">
            {meta.number}. {meta.label}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {attackBadge !== undefined && (
            <span
              className={`font-mono-tabular text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                attackBadge >= 60
                  ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                  : attackBadge >= 32
                    ? 'bg-orange-500/20 border-orange-400/45 text-orange-200'
                    : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
              }`}
            >
              P(atak) {attackBadge.toFixed(0)}%
            </span>
          )}
          <span
            className="font-mono-tabular text-xs font-bold"
            style={{ color: meta.color }}
          >
            {value}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mt-1 pl-4">
        <span className="text-[10px] text-slate-300 leading-snug">
          {meta.diagnosticMeaning}
          {extraSub ? ` · ${extraSub}` : ''}
        </span>
        <span
          className={`text-[9px] font-medium px-1.5 py-0.5 rounded border shrink-0 ${group.badgeClass}`}
        >
          {group.shortLabel}
        </span>
      </div>
    </button>
  );
};
