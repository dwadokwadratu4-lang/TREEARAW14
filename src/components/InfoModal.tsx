import React from 'react';
import {
  Cpu,
  Download,
  Layers,
  Radio,
  Smartphone,
  Sparkles,
  TreePine,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  CHANNEL_GROUP_ORDER,
  CHANNEL_GROUPS,
  CHANNEL_ORDER,
  CHANNELS,
  ChannelId,
  TelemetryState,
} from '../types/telemetry';
import { AiPredictionStages } from './AiPredictionStages';

interface InfoModalProps {
  open: boolean;
  onClose: () => void;
  telemetry: TelemetryState;
  selectedChannel: ChannelId | null;
  onSelectChannel: (id: ChannelId) => void;
}

export const InfoModal: React.FC<InfoModalProps> = ({
  open,
  onClose,
  telemetry,
  selectedChannel,
  onSelectChannel,
}) => {
  const { canPrompt, isIOS, isInstalled, promptInstall } = usePWAInstall();

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Informacje o projekcie i predykcja AI"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[90vh] rounded-xl border border-white/15 bg-[#0b110f]/95 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 shrink-0">
          <div>
            <h2 className="text-base font-bold text-white">
              System Monitoringu Świerka · Cyfrowy Bliźniak (14 kanałów)
            </h2>
            <p className="text-xs text-emerald-300">
              Koncepcja i realizacja: Artur Wierzbicki
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto hud-scroll p-5 space-y-4 text-xs text-slate-200 leading-relaxed">
          {/* Predykcja AI (3 kroki) */}
          <section className="rounded-lg border border-amber-400/25 bg-white/5 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-white text-sm">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>Predykcja AI (3 kroki)</span>
              </div>
              <span className="text-[11px] font-mono-tabular text-amber-300">
                Prognoza TWD/MDS pnia (+1.5 h):{' '}
                {telemetry.predictedDendroUm >= 0 ? '+' : ''}
                {telemetry.predictedDendroUm.toFixed(1)} µm
              </span>
            </div>

            <AiPredictionStages
              telemetry={telemetry}
              selectedChannel={selectedChannel}
              onSelectChannel={(cid) => {
                onSelectChannel(cid);
              }}
            />
          </section>

          <section className="rounded-lg border border-white/10 bg-white/5 p-3.5 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-white text-sm">
              <TreePine className="w-4 h-4 text-emerald-400" />
              <span>Cel projektu i kaskada wyprzedzenia diagnostycznego</span>
            </div>
            <p className="text-slate-300">
              Interaktywny cyfrowy bliźniak stanowiska badawczego świerka pospolitego łączy 14 kanałów pomiarowych
              w sekwencyjnym modelu stresu: najpierw reaguje <strong>VOC glebowy</strong> (48 h przed TWD),{' '}
              <strong>VWC 10 cm</strong>, <strong>Tensiometr</strong> (próg -80 kPa) i <strong>Biopotencjał</strong>{' '}
              (90 min przed sap flow), następnie <strong>Dendrometr korzenia</strong> (6–12 h przed pniem), potem{' '}
              <strong>TWD/MDS pnia</strong>, <strong>Bioimpedancja</strong> i akustyczna <strong>Kawitacja</strong>{' '}
              (poprzedza inwazję o 5–7 dni), a w kontekście <strong>Sumy temp. efektywnych</strong> rośnie odłów w{' '}
              <strong>Pułapce feromonowej</strong> i prawdopodobieństwo <strong>P(atak)</strong>.
            </p>
          </section>

          <section className="rounded-lg border border-white/10 bg-white/5 p-3.5 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-white text-sm">
              <Cpu className="w-4 h-4 text-sky-400" />
              <span>Architektura IoT / ESP32S3R8N16 i 14 kanałów badawczych</span>
            </div>

            {CHANNEL_GROUP_ORDER.map((gid) => {
              const gMeta = CHANNEL_GROUPS[gid];
              const items = CHANNEL_ORDER.filter(
                (cid) => CHANNELS[cid].group === gid
              );
              return (
                <div key={gid} className="space-y-1.5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-white">
                      {gMeta.code}: {gMeta.label}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {gMeta.subtitle}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {items.map((cid) => {
                      const meta = CHANNELS[cid];
                      return (
                        <div
                          key={cid}
                          className="flex items-start gap-2.5 rounded border border-white/10 bg-black/30 p-2"
                        >
                          <span
                            className="w-3 h-3 rounded-full mt-0.5 shrink-0"
                            style={{ backgroundColor: meta.color }}
                          />
                          <div>
                            <div className="font-semibold text-white">
                              {meta.number}. {meta.label} [{meta.unit}]
                            </div>
                            <div className="text-[11px] text-emerald-300 font-medium">
                              {meta.diagnosticMeaning}
                            </div>
                            <div className="text-[10px] text-slate-400 mt-0.5">
                              {meta.description}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </section>

          <section className="rounded-lg border border-white/10 bg-white/5 p-3.5 flex flex-col sm:flex-row items-center gap-4">
            <div className="flex-1 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-white text-sm">
                <Radio className="w-4 h-4 text-violet-400" />
                <span>Tryb WebAR ze znacznikiem HIRO</span>
              </div>
              <p className="text-slate-300">
                Przełącz widok na <strong>[AR]</strong> w górnym pasku, aby uruchomić tylną kamerę urządzenia.
                Drzewo pozostaje ukryte do momentu wykrycia czarnego znacznika <strong>HIRO</strong>, po czym stabilnie
                osadza się na stole. Przycisk <strong>„Zablokuj na stole”</strong> zamraża pozycję modelu, a przesuwanie
                palcem w lewo/prawo obraca całą scenę wokół osi pionowej.
              </p>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 pt-1">
                <Layers className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  Wokół korony lewituje 15 tablic 3D: 14 kanałów badawczych oraz 15. tablica diagnostyczna; obok pnia stoi pułapka feromonowa.
                </span>
              </div>
            </div>

            <div className="shrink-0 bg-white p-2 rounded-lg shadow-inner text-center">
              <svg
                viewBox="0 0 100 100"
                className="w-24 h-24 block"
                aria-label="Znacznik HIRO do trybu WebAR"
              >
                <rect x="0" y="0" width="100" height="100" fill="#000000" />
                <rect x="25" y="25" width="50" height="50" fill="#ffffff" />
                <path
                  d="M32 34 H38 V46 H46 V34 H52 V66 H46 V52 H38 V66 H32 Z"
                  fill="#000000"
                />
                <rect x="57" y="34" width="6" height="32" fill="#000000" />
                <rect x="32" y="70" width="36" height="4" fill="#000000" />
              </svg>
              <div className="text-[10px] font-bold text-slate-900 mt-1 tracking-wider">
                HIRO
              </div>
            </div>
          </section>

          {!isInstalled && (
            <section className="rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Smartphone className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold text-white">
                    Aplikacja pełnoekranowa PWA (Świerk AR)
                  </div>
                  <p className="text-[11px] text-slate-300 mt-0.5">
                    {isIOS
                      ? 'Na iPhonie/iPadzie kliknij ikonę „Udostępnij” w Safari i wybierz „Do ekranu początkowego”, aby uruchamiać bez paska przeglądarki.'
                      : 'Dodaj aplikację do ekranu głównego smartfona, aby korzystać z trybu 3D i WebAR na pełnym ekranie.'}
                  </p>
                </div>
              </div>
              {canPrompt && (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Zainstaluj PWA</span>
                </button>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
