export type TreeHealthState = 'DOBRY' | 'ZŁY' | 'FATALNY';

export type ViewMode = '3d' | 'ar';

export type CameraPresetId =
  | 'overview'
  | 'crown'
  | 'trunk'
  | 'roots'
  | 'trap'
  | 'esp32'
  | 'meteo5m';

export type ChannelGroupId = 'bezposrednie' | 'posrednie' | 'kontekstowe';

export interface ChannelGroupMeta {
  id: ChannelGroupId;
  code: string;
  label: string;
  shortLabel: string;
  subtitle: string;
  badgeClass: string;
}

export const CHANNEL_GROUPS: Record<ChannelGroupId, ChannelGroupMeta> = {
  bezposrednie: {
    id: 'bezposrednie',
    code: 'GRUPA A',
    label: 'Badania bezpośrednie',
    shortLabel: 'Bezpośrednie',
    subtitle: 'Fizjologia drzewa',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  },
  posrednie: {
    id: 'posrednie',
    code: 'GRUPA B',
    label: 'Badania pośrednie',
    shortLabel: 'Pośrednie',
    subtitle: 'Gleba i mikroklimat',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/35',
  },
  kontekstowe: {
    id: 'kontekstowe',
    code: 'GRUPA C',
    label: 'Badania kontekstowe',
    shortLabel: 'Kontekstowe',
    subtitle: 'Ryzyko kornika drukarza',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-400/35',
  },
};

export const CHANNEL_GROUP_ORDER: ChannelGroupId[] = [
  'bezposrednie',
  'posrednie',
  'kontekstowe',
];

export type ChannelId =
  | 'twd_pnia'
  | 'dendrometr_korzenia'
  | 'biopotencjal'
  | 'bioimpedancja'
  | 'kawitacja'
  | 'vwc_10'
  | 'vwc_60'
  | 'tensiometr'
  | 'temp_kory'
  | 'vpd'
  | 'opad_podkoronowy'
  | 'voc_glebowy'
  | 'suma_temp'
  | 'pulapka_feromonowa';

export interface ChannelMeta {
  id: ChannelId;
  number: number;
  group: ChannelGroupId;
  label: string;
  shortLabel: string;
  color: string;
  unit: string;
  diagnosticMeaning: string;
  sensorLocation: string;
  description: string;
}

export const CHANNELS: Record<ChannelId, ChannelMeta> = {
  // GRUPA A: BADANIA BEZPOŚREDNIE (FIZJOLOGIA DRZEWA)
  twd_pnia: {
    id: 'twd_pnia',
    number: 1,
    group: 'bezposrednie',
    label: 'TWD/MDS – dendrometr pnia',
    shortLabel: 'TWD/MDS pnia',
    color: '#f59e0b',
    unit: 'µm',
    diagnosticMeaning: 'Potwierdzenie stresu wodnego',
    sensorLocation: 'Punkt pomiarowy na pniu (1,4 m)',
    description: 'Dobowe kurczenie i pęcznienie pnia świerka (Tree Water Deficit / MDS).',
  },
  dendrometr_korzenia: {
    id: 'dendrometr_korzenia',
    number: 2,
    group: 'bezposrednie',
    label: 'Dendrometr korzenia',
    shortLabel: 'Dendrometr korz.',
    color: '#facc15',
    unit: 'µm',
    diagnosticMeaning: 'Wyprzedza pień o 6–12 h',
    sensorLocation: 'Główny korzeń w przekroju gleby',
    description: 'Rejestruje deficyt turgoru w głównym korzeniu z 6–12 h wyprzedzeniem względem pnia.',
  },
  biopotencjal: {
    id: 'biopotencjal',
    number: 3,
    group: 'bezposrednie',
    label: 'Biopotencjał pnia/korzenia',
    shortLabel: 'Biopotencjał',
    color: '#ec4899',
    unit: 'mV',
    diagnosticMeaning: 'Wyprzedza SAP FLOW o 90 min (pomiar bez grzałki)',
    sensorLocation: 'Elektrody na szyi korzeniowej',
    description: 'Pasywny pomiar potencjałów bioelektrycznych transportu ksylemowego bez podgrzewania.',
  },
  bioimpedancja: {
    id: 'bioimpedancja',
    number: 4,
    group: 'bezposrednie',
    label: 'Bioimpedancja pnia',
    shortLabel: 'Bioimpedancja',
    color: '#a855f7',
    unit: 'kΩ',
    diagnosticMeaning: 'Korelacja z TWD r = 0,88',
    sensorLocation: 'Czujnik impedancyjny na pniu',
    description: 'Oporność elektryczna tkanek łyka i miazgi rosnąca przy odwodnieniu pnia.',
  },
  kawitacja: {
    id: 'kawitacja',
    number: 5,
    group: 'bezposrednie',
    label: 'Kawitacja – klik/h',
    shortLabel: 'Kawitacja',
    color: '#f43f5e',
    unit: 'klik/h',
    diagnosticMeaning: 'Licznik strat przewodnictwa, „poprzedzenie” inwazji kornika o 5–7 dni',
    sensorLocation: 'Czujnik akustyczny na pniu',
    description: 'Ultradźwiękowy detektor pękania słupa wody w cewkach ksylemu (embolia).',
  },

  // GRUPA B: BADANIA POŚREDNIE (GLEBA I MIKROKLIMAT)
  vwc_10: {
    id: 'vwc_10',
    number: 6,
    group: 'posrednie',
    label: 'VWC gleby 10 cm',
    shortLabel: 'VWC 10 cm',
    color: '#06b6d4',
    unit: '%',
    diagnosticMeaning: 'Model wysychania, 8 dni do kryzysu',
    sensorLocation: 'Płytka warstwa przekroju gleby (10 cm)',
    description: 'Objętościowa wilgotność gleby w płytkiej strefie drobnych korzeni.',
  },
  vwc_60: {
    id: 'vwc_60',
    number: 7,
    group: 'posrednie',
    label: 'VWC gleby 60 cm',
    shortLabel: 'VWC 60 cm',
    color: '#3b82f6',
    unit: '%',
    diagnosticMeaning: 'Rezerwa głęboka, różnica 10 vs 60 cm = wyprzedzenie',
    sensorLocation: 'Głęboka warstwa przekroju gleby (60 cm)',
    description: 'Głęboka retencja wodna profilu glebowego i gradient wilgotności 10 vs 60 cm.',
  },
  tensiometr: {
    id: 'tensiometr',
    number: 8,
    group: 'posrednie',
    label: 'Tensiometr gleby',
    shortLabel: 'Tensiometr',
    color: '#38bdf8',
    unit: 'kPa',
    diagnosticMeaning: 'Czy korzeń jeszcze „ciągnie”, próg graniczny -80 kPa',
    sensorLocation: 'Strefa korzeniowa w glebie',
    description: 'Siła ssąca gleby (potencjał macierzowy); poniżej -80 kPa pobór wody ustaje.',
  },
  temp_kory: {
    id: 'temp_kory',
    number: 9,
    group: 'posrednie',
    label: 'Temperatura kory – pień N/S',
    shortLabel: 'Temp. kory N/S',
    color: '#f97316',
    unit: '°C',
    diagnosticMeaning: 'Korelacja radiacyjna, stres termiczny (różnica strony N i S)',
    sensorLocation: 'Strona północna (N) i południowa (S) pnia',
    description: 'Gradient termiczny nasłonecznionej (S) i zacienionej (N) strony pnia świerka.',
  },
  vpd: {
    id: 'vpd',
    number: 10,
    group: 'posrednie',
    label: 'VPD – temp. / wilg. powietrza',
    shortLabel: 'VPD powietrza',
    color: '#10b981',
    unit: 'kPa',
    diagnosticMeaning: 'Najsilniejszy predyktor TWDr, r = 0,78',
    sensorLocation: 'Czujnik na wysokości korony / pnia i stacji 5m',
    description: 'Niedosyt prężności pary wodnej napędzający transpirację korony.',
  },
  opad_podkoronowy: {
    id: 'opad_podkoronowy',
    number: 11,
    group: 'posrednie',
    label: 'Opad podkoronowy',
    shortLabel: 'Opad podkor.',
    color: '#2dd4bf',
    unit: 'mm',
    diagnosticMeaning: 'Ile wody realnie doszło do gleby pod koroną',
    sensorLocation: 'Deszczomierz pod gałęziami świerka',
    description: 'Rzeczywisty dopływ wody opadowej po uwzględnieniu intercepcji korony.',
  },
  voc_glebowy: {
    id: 'voc_glebowy',
    number: 12,
    group: 'posrednie',
    label: 'VOC glebowy – etylen/CO2',
    shortLabel: 'VOC glebowy',
    color: '#84cc16',
    unit: 'ppm',
    diagnosticMeaning: 'Korzenie duszą się 48 h przed TWD',
    sensorLocation: 'Czujnik gazowy w strefie korzeniowej',
    description: 'Emisja etylenu i CO2 sygnalizująca stres tlenowy lub zamieranie korzeni.',
  },

  // GRUPA C: BADANIA KONTEKSTOWE (RYZYKO KORNIKA DRUKARZA)
  suma_temp: {
    id: 'suma_temp',
    number: 13,
    group: 'kontekstowe',
    label: 'Suma temp. efektywnych',
    shortLabel: 'Suma temp. °D',
    color: '#ef4444',
    unit: '°D',
    diagnosticMeaning: 'Okno rójki i ryzyko ataku kornika',
    sensorLocation: 'Czujnik mikroklimatyczny (stacja 5 m)',
    description: 'Skumulowane stopniodni powyżej progu termicznego rozwoju kornika drukarza.',
  },
  pulapka_feromonowa: {
    id: 'pulapka_feromonowa',
    number: 14,
    group: 'kontekstowe',
    label: 'Odłowy / pułapki feromonowe',
    shortLabel: 'Pułapka ferom.',
    color: '#e879f9',
    unit: 'szt./tydz.',
    diagnosticMeaning: 'Monitorowanie populacji kornika drukarza i prawdopodobieństwo ataku',
    sensorLocation: 'Leśna pułapka feromonowa obok świerka (2,5 m)',
    description: 'Bieżąca presja populacyjna Ips typographus i wyliczone ryzyko P(atak) %.',
  },
};

export const CHANNEL_ORDER: ChannelId[] = [
  'twd_pnia',
  'dendrometr_korzenia',
  'biopotencjal',
  'bioimpedancja',
  'kawitacja',
  'vwc_10',
  'vwc_60',
  'tensiometr',
  'temp_kory',
  'vpd',
  'opad_podkoronowy',
  'voc_glebowy',
  'suma_temp',
  'pulapka_feromonowa',
];

export interface SoilControls {
  soilTemp10: number; // °C (5..45) - Czujnik temperatury gleby nr 3 (10 cm)
  soilMoisture10: number; // % (0..100) - VWC gleby 10 cm
  soilTemp60: number; // °C (5..40) - Czujnik temperatury gleby nr 4 (60 cm)
  soilMoisture60: number; // % (0..100) - VWC gleby 60 cm
}

export interface ChannelSample {
  totalHours: number;
  day: number;
  hourOfDay: number;
  twdPnia: number; // µm
  dendrometrKorzenia: number; // µm
  biopotencjal: number; // mV
  bioimpedancja: number; // kΩ
  kawitacja: number; // klik/h
  vwc10: number; // %
  vwc60: number; // %
  tensiometr: number; // kPa
  tempKoryS: number; // °C
  tempKoryN: number; // °C
  vpd: number; // kPa
  opadPodkoronowy: number; // mm
  vocGlebowy: number; // ppm
  sumaTemp: number; // °D
  pulapkaOdlowy: number; // szt./tydz.
  pAtak: number; // %
  // Kontekst stacji meteo
  meteo5mTemp: number; // °C
  meteo5mHumidity: number; // %
  meteo5mPressure: number; // hPa
}

export interface TelemetryState {
  // Czas symulacji
  totalHours: number;
  day: number;
  hourOfDay: number; // 0..24

  // Tryb suszy
  droughtMode: boolean;

  // Warunki słoneczne
  sunElevation: number; // -1..1
  sunAzimuthRad: number;
  solarIntensity: number; // 0..1

  // Stacja mikroklimatyczna 5m i IMGW
  airTemp5m: number; // °C
  airHumidity5m: number; // %
  pressure5m: number; // hPa
  imgwTemp: number; // °C
  imgwHumidity: number; // %

  // GRUPA A: Bezpośrednie (Fizjologia drzewa)
  dendroValueUm: number; // 1. TWD/MDS pnia (µm)
  dendroAmplitudeUm: number; // µm
  predictedDendroUm: number; // µm (prognoza AI +1.5h)
  trunkScaleDelta: number;
  rootDendroUm: number; // 2. Dendrometr korzenia (µm)
  rootDendroAmplitudeUm: number;
  biopotentialMv: number; // 3. Biopotencjał pnia/korzenia (mV)
  bioImpedanceKOhm: number; // 4. Bioimpedancja pnia (kΩ)
  cavitationClicksPerH: number; // 5. Kawitacja (klik/h)

  // GRUPA B: Pośrednie (Gleba i mikroklimat)
  // (6. VWC 10 cm i 7. VWC 60 cm w SoilControls)
  soilTensiometerKPa: number; // 8. Tensiometr gleby (kPa)
  barkTemp1Sunny: number; // 9. Temp. kory S (°C)
  barkTemp2Shaded: number; // 9. Temp. kory N (°C)
  vpdKpa: number; // 10. VPD (kPa)
  throughfallMm: number; // 11. Opad podkoronowy (mm)
  soilVocPpm: number; // 12. VOC glebowy etylen/CO2 (ppm)

  // GRUPA C: Kontekstowe (Ryzyko kornika)
  effectiveTempSumDD: number; // 13. Suma temp. efektywnych (°D)
  beetleTrapCount: number; // 14. Odłowy w pułapce feromonowej (szt./tydz.)
  beetleAttackProbPct: number; // 14. P(atak) (%)

  // Wewnętrzne stany opóźnienia kaskady biologicznej (0..1)
  earlySoilStressLag: number; // VOC / Tensiometr / Biopotencjał (najszybsze)
  rootStressLag: number; // Dendrometr korzenia (wyprzedza pień o 6-12 h)
  trunkStressLag: number; // TWD pnia / Bioimpedancja / Kawitacja

  // Warunki biologiczne i stan drzewa
  health: number; // 0..100
  stressIndex: number; // 0..1
  stressHours: number; // 0..72+
  beetleInfestation: boolean;
  beetleIntensity: number; // 0..1
  treeState: TreeHealthState;
  statusReason: string;

  // Ostatnie 24 godziny wielokanałowych próbek
  history: ChannelSample[];
}
