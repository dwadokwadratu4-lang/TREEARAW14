import {
  ChannelSample,
  SoilControls,
  TelemetryState,
  TreeHealthState,
} from '../types/telemetry';

export const DEFAULT_SOIL_CONTROLS: SoilControls = {
  soilTemp10: 14.5,
  soilMoisture10: 62,
  soilTemp60: 11.2,
  soilMoisture60: 68,
};

export interface WeatherSeeds {
  tempBias: number;
  humidityBias: number;
  pressureBase: number;
  phaseOffset: number;
}

export function createWeatherSeeds(): WeatherSeeds {
  return {
    tempBias: (Math.random() - 0.5) * 1.8,
    humidityBias: (Math.random() - 0.5) * 5.0,
    pressureBase: 1014 + (Math.random() - 0.5) * 6.0,
    phaseOffset: Math.random() * Math.PI * 2,
  };
}

function smoothNoise(t: number, seed: number): number {
  return (
    Math.sin(t * 0.37 + seed) * 0.5 +
    Math.sin(t * 0.83 + seed * 1.7) * 0.3 +
    Math.cos(t * 1.91 + seed * 0.6) * 0.2
  );
}

/**
 * Ciśnienie nasyconej pary wodnej wg równania Magnusa-Tetensa [kPa] oraz VPD [kPa]
 */
function computeVpdKpa(tempC: number, humidityPct: number): number {
  const es = 0.61078 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const vpd = es * (1 - Math.max(0, Math.min(100, humidityPct)) / 100);
  return Math.max(0.05, vpd);
}

/**
 * Tensiometr glebowy [kPa] w funkcji wilgotności 10/60 cm i temperatury gleby.
 * Próg graniczny dla świerka: -80 kPa (poniżej korzeń przestaje pobierać wodę).
 */
function computeSoilTensiometerKPa(soil: SoilControls): number {
  const effMoist = soil.soilMoisture10 * 0.48 + soil.soilMoisture60 * 0.52;
  // Krzywa retencji: 70% -> -14 kPa, 45% -> -38 kPa, 26% -> -80 kPa, 10% -> -145 kPa
  const dryness = Math.max(0, 78 - effMoist);
  const baseKpa = -8 - Math.pow(dryness / 15.5, 1.85) * 6.2;
  const tempPenalty = Math.max(0, soil.soilTemp10 - 20) * 1.15;
  return Math.max(-185, Math.min(-4, baseKpa - tempPenalty));
}

function computeEnvironmentAtHour(
  totalHours: number,
  soil: SoilControls,
  seeds: WeatherSeeds,
  healthFactor: number,
  droughtMode: boolean,
  earlySoilStressLag: number,
  rootStressLag: number,
  trunkStressLag: number,
  effectiveTempSumDD: number,
  stressHours: number,
  beetleInfestation: boolean
) {
  const hourOfDay = ((totalHours % 24) + 24) % 24;
  const day = Math.floor(totalHours / 24) + 1;

  // Słońce: wschód ok. 5:30, górowanie 13:00, zachód ok. 20:30
  const sunAngle = ((hourOfDay - 5.5) / 15) * Math.PI;
  const rawElevation =
    hourOfDay >= 5.5 && hourOfDay <= 20.5 ? Math.sin(sunAngle) : -0.35;
  const sunElevation = Math.max(-1, Math.min(1, rawElevation));
  const solarIntensity = Math.max(0, sunElevation);
  const sunAzimuthRad = ((hourOfDay - 13) / 12) * Math.PI * 0.75;

  // Dobowy przebieg pogody
  const diurnalWave = Math.sin(((hourOfDay - 8.5) / 24) * Math.PI * 2);
  const weatherDrift = smoothNoise(totalHours * 0.14, seeds.phaseOffset);
  const microGust = smoothNoise(totalHours * 1.1, seeds.phaseOffset + 4.1);

  let airTemp5m: number;
  let airHumidity5m: number;

  if (droughtMode) {
    // Ekstremalna susza i upał: temperatura powietrza 34°C – 42°C, wilgotność 15% – 25%
    const rawHeat =
      38.0 + diurnalWave * 2.4 + weatherDrift * 1.2 + microGust * 0.45;
    airTemp5m = Math.max(34.0, Math.min(42.0, rawHeat));
    const rawDry =
      20.0 - diurnalWave * 3.0 - weatherDrift * 1.4 + microGust * 0.9;
    airHumidity5m = Math.max(15.0, Math.min(25.0, rawDry));
  } else {
    const rawTemp =
      18.2 +
      seeds.tempBias +
      diurnalWave * 5.2 +
      weatherDrift * 1.8 +
      microGust * 0.4;
    airTemp5m = Math.max(9.0, Math.min(26.5, rawTemp));

    const rawHum =
      68 +
      seeds.humidityBias -
      diurnalWave * 14 +
      weatherDrift * 4.5 +
      microGust * 1.8;
    airHumidity5m = Math.max(44, Math.min(92, rawHum));
  }

  // Ciśnienie atmosferyczne
  const pressure5m =
    seeds.pressureBase +
    (droughtMode ? 6.5 : 0) +
    Math.sin(totalHours * 0.045 + seeds.phaseOffset) * 6.5 +
    Math.cos(totalHours * 0.14 + seeds.phaseOffset * 2) * 1.6;

  // Dane regionalne IMGW
  const imgwTemp = airTemp5m + 0.8 + Math.sin(totalHours * 0.22 + 1.1) * 0.5;
  const imgwHumidity = Math.max(
    14,
    Math.min(95, airHumidity5m - 2.8 + Math.cos(totalHours * 0.19) * 1.5)
  );

  // VPD (kPa) – najsilniejszy predyktor TWDr (r = 0,78)
  const vpdKpa = computeVpdKpa(airTemp5m, airHumidity5m);

  // Opad podkoronowy (mm) – woda docierająca pod koronę świerka
  let throughfallMm = 0;
  if (!droughtMode) {
    const rainCycle = Math.sin(totalHours * 0.26 + seeds.phaseOffset * 1.3);
    if (airHumidity5m > 71 && rainCycle > 0.25) {
      throughfallMm =
        (rainCycle - 0.25) * 4.2 * ((airHumidity5m - 65) / 25) +
        Math.max(0, microGust * 0.2);
    } else if (soil.soilMoisture10 > 74) {
      throughfallMm = 0.6 + Math.max(0, rainCycle * 1.1);
    }
  }
  throughfallMm = Math.max(0, Math.min(18, throughfallMm));

  // Tensiometr gleby (kPa)
  const soilTensiometerKPa = computeSoilTensiometerKPa(soil);

  // Docelowy stres wodno-termiczny korzeni (0..1)
  const moistureWeighted =
    soil.soilMoisture10 * 0.45 + soil.soilMoisture60 * 0.55;
  const droughtStress =
    moistureWeighted < 44
      ? Math.min(1, Math.pow((44 - moistureWeighted) / 36, 1.25))
      : moistureWeighted > 92
        ? (moistureWeighted - 92) / 14
        : 0;

  const hypoxiaStress =
    soil.soilMoisture10 > 85
      ? Math.min(1, (soil.soilMoisture10 - 85) / 15)
      : 0;
  const heat10Stress =
    soil.soilTemp10 > 22 ? Math.min(1, (soil.soilTemp10 - 22) / 16) : 0;
  const heat60Stress =
    soil.soilTemp60 > 18 ? Math.min(1, (soil.soilTemp60 - 18) / 14) : 0;
  const airHeatStress =
    airTemp5m > 28 && airHumidity5m < 40
      ? Math.min(0.45, ((airTemp5m - 28) / 14) * 0.45)
      : 0;

  const stressIndex = Math.max(
    0,
    Math.min(
      1,
      droughtStress * 0.54 +
        heat10Stress * 0.22 +
        heat60Stress * 0.24 +
        airHeatStress
    )
  );

  // KANAŁ 12: VOC glebowy (etylen / CO2) [ppm] – reaguje najszybciej (48 h przed TWD)
  const targetVocStress = Math.max(
    earlySoilStressLag,
    hypoxiaStress * 0.95,
    droughtStress * 0.85 + heat10Stress * 0.4
  );
  const soilVocPpm = Math.max(
    14,
    Math.min(
      420,
      22 +
        targetVocStress * 265 +
        hypoxiaStress * 115 +
        Math.sin(totalHours * 0.45) * 4.5 +
        microGust * 3.0
    )
  );

  // KANAŁ 3: Biopotencjał pnia/korzenia [mV] – wyprzedza SAP FLOW o 90 min (pomiar bez grzałki)
  const sapDrive = Math.max(
    0,
    Math.min(1.4, solarIntensity * (0.45 + vpdKpa * 0.25))
  );
  const biopotentialMv =
    18.5 * (1 - earlySoilStressLag * 1.65) +
    sapDrive * 11.5 * (1 - earlySoilStressLag * 0.85) -
    earlySoilStressLag * 32.0 +
    microGust * 1.4;

  // KANAŁ 2: Dendrometr korzenia [µm] – wyprzedza pień o 6–12 h (napędzany przez rootStressLag)
  const rootTranspirationEff = Math.max(
    0.05,
    (1 - rootStressLag * 0.86) * (0.3 + 0.7 * healthFactor)
  );
  const rootDiurnalPhase = Math.cos(((hourOfDay - 3.5) / 24) * Math.PI * 2);
  const rootDendroAmplitudeUm = Math.max(
    1.0,
    48 * rootTranspirationEff * (0.2 + 0.8 * healthFactor)
  );
  const rootBaselineShrinkUm =
    -(1 - healthFactor) * 105 - rootStressLag * 54;
  const rootDendroUm =
    rootBaselineShrinkUm +
    rootDiurnalPhase * rootDendroAmplitudeUm +
    microGust * 0.8;

  // KANAŁ 1: TWD/MDS – dendrometr pnia [µm] (opóźniony o 6-12 h względem korzenia -> trunkStressLag)
  const trunkTranspirationEff = Math.max(
    0.04,
    (1 - trunkStressLag * 0.88) *
      (1 - heat60Stress * 0.35) *
      (0.25 + 0.75 * healthFactor)
  );
  const diurnalDendroPhase = Math.cos(((hourOfDay - 4.5) / 24) * Math.PI * 2);
  const maxHealthyAmp = 64;
  const dendroAmplitudeUm = Math.max(
    1.2,
    maxHealthyAmp * trunkTranspirationEff * (0.18 + 0.82 * healthFactor)
  );
  const baselineShrinkUm =
    -(1 - healthFactor) * 145 - trunkStressLag * 48;
  const dendroValueUm =
    baselineShrinkUm + diurnalDendroPhase * dendroAmplitudeUm + microGust * 1.0;

  // Prognoza AI na +1.5h
  const futureHour = (((hourOfDay + 1.5) % 24) + 24) % 24;
  const futurePhase = Math.cos(((futureHour - 4.5) / 24) * Math.PI * 2);
  const predictedDendroUm =
    baselineShrinkUm +
    (droughtMode ? -6 : 0) +
    futurePhase * dendroAmplitudeUm;

  const trunkScaleDelta = Math.max(
    -0.045,
    Math.min(0.025, dendroValueUm * 0.00022)
  );

  // KANAŁ 4: Bioimpedancja pnia [kΩ] – silna korelacja z TWD (r = 0,88)
  const twdDeficit = Math.max(0, -dendroValueUm);
  const bioImpedanceKOhm = Math.max(
    10.5,
    Math.min(
      115,
      14.2 +
        twdDeficit * 0.34 +
        trunkStressLag * 14.5 -
        diurnalDendroPhase * 1.4 +
        microGust * 0.45
    )
  );

  // KANAŁ 5: Kawitacja – klik/h – licznik strat przewodnictwa, poprzedza inwazję kornika o 5–7 dni
  const tensioCrisis = Math.max(0, (-soilTensiometerKPa - 42) / 65);
  const cavitationRaw =
    4 +
    Math.pow(Math.max(0, trunkStressLag * 0.65 + rootStressLag * 0.35), 1.55) *
      420 +
    Math.pow(tensioCrisis, 1.4) * 190 +
    (vpdKpa > 2.2 ? (vpdKpa - 2.2) * 36 : 0) +
    (beetleInfestation ? 140 : 0) +
    Math.max(0, microGust * 6);
  const cavitationClicksPerH = Math.max(2, Math.min(820, cavitationRaw));

  // KANAŁ 9: Temperatura kory – pień S (nasłoneczniona) i N (zacieniona)
  const solarBarkBoost =
    solarIntensity * (6.8 + (1 - trunkTranspirationEff) * 8.2);
  const coolingShade = trunkTranspirationEff * 1.4;
  const barkTemp1Sunny = airTemp5m + solarBarkBoost + microGust * 0.25;
  const barkTemp2Shaded =
    airTemp5m + solarIntensity * 1.1 - coolingShade + microGust * 0.15;

  // KANAŁ 14: Odłowy w pułapce feromonowej [szt./tydz.] i P(atak) [%]
  const degreeDayFactor = Math.max(
    0,
    Math.min(1, (effectiveTempSumDD - 440) / 310)
  );
  const flightTempFactor = Math.max(0, Math.min(1, (airTemp5m - 15) / 14));
  const treeVulnerability = Math.max(
    0,
    Math.min(
      1,
      (cavitationClicksPerH / 380) * 0.48 +
        (stressHours / 72) * 0.34 +
        trunkStressLag * 0.18
    )
  );

  const rawAttackProb =
    5 +
    degreeDayFactor * 36 +
    flightTempFactor * 18 +
    treeVulnerability * 42 +
    (droughtMode ? 12 : 0) +
    (beetleInfestation ? 28 : 0);
  const beetleAttackProbPct = Math.max(
    2,
    Math.min(99, rawAttackProb)
  );

  const trapCountRaw =
    5 +
    degreeDayFactor * 115 +
    flightTempFactor * 55 +
    treeVulnerability * 145 +
    (beetleInfestation ? 95 : 0) +
    Math.sin(totalHours * 0.31 + seeds.phaseOffset) * 4;
  const beetleTrapCount = Math.max(2, Math.round(trapCountRaw));

  return {
    day,
    hourOfDay,
    sunElevation,
    sunAzimuthRad,
    solarIntensity,
    airTemp5m,
    airHumidity5m,
    pressure5m,
    imgwTemp,
    imgwHumidity,
    vpdKpa,
    throughfallMm,
    soilTensiometerKPa,
    soilVocPpm,
    biopotentialMv,
    rootDendroUm,
    rootDendroAmplitudeUm,
    dendroValueUm,
    dendroAmplitudeUm,
    predictedDendroUm,
    trunkScaleDelta,
    bioImpedanceKOhm,
    cavitationClicksPerH,
    barkTemp1Sunny,
    barkTemp2Shaded,
    effectiveTempSumDD,
    beetleTrapCount,
    beetleAttackProbPct,
    stressIndex,
  };
}

function buildSample(
  totalHours: number,
  env: ReturnType<typeof computeEnvironmentAtHour>,
  soil: SoilControls
): ChannelSample {
  return {
    totalHours,
    day: env.day,
    hourOfDay: env.hourOfDay,
    twdPnia: Number(env.dendroValueUm.toFixed(1)),
    dendrometrKorzenia: Number(env.rootDendroUm.toFixed(1)),
    biopotencjal: Number(env.biopotentialMv.toFixed(1)),
    bioimpedancja: Number(env.bioImpedanceKOhm.toFixed(1)),
    kawitacja: Math.round(env.cavitationClicksPerH),
    vwc10: Number(soil.soilMoisture10.toFixed(1)),
    vwc60: Number(soil.soilMoisture60.toFixed(1)),
    tensiometr: Number(env.soilTensiometerKPa.toFixed(1)),
    tempKoryS: Number(env.barkTemp1Sunny.toFixed(1)),
    tempKoryN: Number(env.barkTemp2Shaded.toFixed(1)),
    vpd: Number(env.vpdKpa.toFixed(2)),
    opadPodkoronowy: Number(env.throughfallMm.toFixed(1)),
    vocGlebowy: Math.round(env.soilVocPpm),
    sumaTemp: Number(env.effectiveTempSumDD.toFixed(1)),
    pulapkaOdlowy: env.beetleTrapCount,
    pAtak: Number(env.beetleAttackProbPct.toFixed(0)),
    meteo5mTemp: Number(env.airTemp5m.toFixed(1)),
    meteo5mHumidity: Number(env.airHumidity5m.toFixed(1)),
    meteo5mPressure: Number(env.pressure5m.toFixed(0)),
  };
}

function evaluateHealthState(
  health: number,
  stressIndex: number,
  beetleInfestation: boolean
): { treeState: TreeHealthState; statusReason: string } {
  if (health < 25) {
    return {
      treeState: 'FATALNY',
      statusReason: beetleInfestation
        ? 'Krytyczne zniszczenie łyka przez kornika drukarza i zamieranie korony.'
        : 'Skrajny deficyt wodny i przegrzanie systemu korzeniowego — śmierć drzewa.',
    };
  }
  if (health < 65 || beetleInfestation || stressIndex >= 0.52) {
    if (beetleInfestation) {
      return {
        treeState: 'ZŁY',
        statusReason:
          'Inwazja kornika drukarza (>72h stresu)! Wysokie odłowy w pułapce feromonowej.',
      };
    }
    if (stressIndex >= 0.42) {
      return {
        treeState: 'ZŁY',
        statusReason:
          'Stres wodno-termiczny: spadek tensiometru i biopotencjału, wzrost kawitacji.',
      };
    }
    return {
      treeState: 'ZŁY',
      statusReason:
        'Osłabiona kondycja igliwia po okresie stresu — trwa powolna regeneracja.',
    };
  }
  return {
    treeState: 'DOBRY',
    statusReason:
      'Prawidłowa transpiracja, niskie VPD i pełna dobowa praca dendrometrów.',
  };
}

export function createInitialTelemetryState(
  soil: SoilControls,
  seeds: WeatherSeeds
): TelemetryState {
  const startTotalHours = 10.0;
  const initialDD = 425.0;
  const history: ChannelSample[] = [];

  for (let i = 96; i >= 0; i--) {
    const h = startTotalHours - i * 0.25;
    const ddAtH = initialDD - i * 0.08;
    const env = computeEnvironmentAtHour(
      h,
      soil,
      seeds,
      0.96,
      false,
      0.04,
      0.03,
      0.02,
      ddAtH,
      0,
      false
    );
    history.push(buildSample(h, env, soil));
  }

  const current = computeEnvironmentAtHour(
    startTotalHours,
    soil,
    seeds,
    0.96,
    false,
    0.04,
    0.03,
    0.02,
    initialDD,
    0,
    false
  );

  return {
    totalHours: startTotalHours,
    day: current.day,
    hourOfDay: current.hourOfDay,
    droughtMode: false,
    sunElevation: current.sunElevation,
    sunAzimuthRad: current.sunAzimuthRad,
    solarIntensity: current.solarIntensity,
    airTemp5m: current.airTemp5m,
    airHumidity5m: current.airHumidity5m,
    pressure5m: current.pressure5m,
    imgwTemp: current.imgwTemp,
    imgwHumidity: current.imgwHumidity,
    dendroValueUm: current.dendroValueUm,
    dendroAmplitudeUm: current.dendroAmplitudeUm,
    predictedDendroUm: current.predictedDendroUm,
    trunkScaleDelta: current.trunkScaleDelta,
    rootDendroUm: current.rootDendroUm,
    rootDendroAmplitudeUm: current.rootDendroAmplitudeUm,
    biopotentialMv: current.biopotentialMv,
    bioImpedanceKOhm: current.bioImpedanceKOhm,
    cavitationClicksPerH: current.cavitationClicksPerH,
    soilTensiometerKPa: current.soilTensiometerKPa,
    barkTemp1Sunny: current.barkTemp1Sunny,
    barkTemp2Shaded: current.barkTemp2Shaded,
    vpdKpa: current.vpdKpa,
    throughfallMm: current.throughfallMm,
    soilVocPpm: current.soilVocPpm,
    effectiveTempSumDD: current.effectiveTempSumDD,
    beetleTrapCount: current.beetleTrapCount,
    beetleAttackProbPct: current.beetleAttackProbPct,
    earlySoilStressLag: 0.04,
    rootStressLag: 0.03,
    trunkStressLag: 0.02,
    health: 96,
    stressIndex: current.stressIndex,
    stressHours: 0,
    beetleInfestation: false,
    beetleIntensity: 0,
    treeState: 'DOBRY',
    statusReason:
      'Prawidłowa transpiracja, niskie VPD i pełna dobowa praca dendrometrów.',
    history,
  };
}

/**
 * Natychmiastowa reakcja przy ręcznym przesunięciu suwaków gleby lub przełączeniu TRYBU: SUSZA,
 * z zachowaniem sekwencyjnego wyprzedzenia czasowego między grupami kanałów.
 */
export function applySoilControlsChange(
  prev: TelemetryState,
  soil: SoilControls,
  seeds: WeatherSeeds
): TelemetryState {
  const probeEnv = computeEnvironmentAtHour(
    prev.totalHours,
    soil,
    seeds,
    prev.health / 100,
    prev.droughtMode,
    prev.earlySoilStressLag,
    prev.rootStressLag,
    prev.trunkStressLag,
    prev.effectiveTempSumDD,
    prev.stressHours,
    prev.beetleInfestation
  );

  // Sekwencyjna odpowiedź kaskadowa przy ręcznej zmianie:
  // 1) Wczesne wskaźniki (VOC, Tensiometr, Biopotencjał) reagują najsilniej od razu (82%)
  const nextEarlyLag =
    prev.earlySoilStressLag * 0.18 + probeEnv.stressIndex * 0.82;
  // 2) Dendrometr korzenia (wyprzedza pień o 6-12 h) reaguje w ~48% od razu
  const nextRootLag = prev.rootStressLag * 0.52 + probeEnv.stressIndex * 0.48;
  // 3) TWD pnia / Bioimpedancja / Kawitacja reagują wolniej (~24% od razu, reszta w czasie)
  const nextTrunkLag = prev.trunkStressLag * 0.76 + probeEnv.stressIndex * 0.24;

  const targetEquilibriumHealth = Math.max(
    15,
    Math.min(98, 98 - probeEnv.stressIndex * 74)
  );
  const blendedHealth =
    probeEnv.stressIndex >= 0.45
      ? Math.min(prev.health, prev.health * 0.72 + targetEquilibriumHealth * 0.28)
      : prev.health * 0.82 + targetEquilibriumHealth * 0.18;

  const nextHealth = Math.max(0, Math.min(100, blendedHealth));
  const env = computeEnvironmentAtHour(
    prev.totalHours,
    soil,
    seeds,
    nextHealth / 100,
    prev.droughtMode,
    nextEarlyLag,
    nextRootLag,
    nextTrunkLag,
    prev.effectiveTempSumDD,
    prev.stressHours,
    prev.beetleInfestation
  );

  const { treeState, statusReason } = evaluateHealthState(
    nextHealth,
    env.stressIndex,
    prev.beetleInfestation
  );

  const updatedLast = buildSample(prev.totalHours, env, soil);
  const nextHistory =
    prev.history.length > 0
      ? [...prev.history.slice(0, -1), updatedLast]
      : [updatedLast];

  return {
    ...prev,
    airTemp5m: env.airTemp5m,
    airHumidity5m: env.airHumidity5m,
    pressure5m: env.pressure5m,
    imgwTemp: env.imgwTemp,
    imgwHumidity: env.imgwHumidity,
    dendroValueUm: env.dendroValueUm,
    dendroAmplitudeUm: env.dendroAmplitudeUm,
    predictedDendroUm: env.predictedDendroUm,
    trunkScaleDelta: env.trunkScaleDelta,
    rootDendroUm: env.rootDendroUm,
    rootDendroAmplitudeUm: env.rootDendroAmplitudeUm,
    biopotentialMv: env.biopotentialMv,
    bioImpedanceKOhm: env.bioImpedanceKOhm,
    cavitationClicksPerH: env.cavitationClicksPerH,
    soilTensiometerKPa: env.soilTensiometerKPa,
    barkTemp1Sunny: env.barkTemp1Sunny,
    barkTemp2Shaded: env.barkTemp2Shaded,
    vpdKpa: env.vpdKpa,
    throughfallMm: env.throughfallMm,
    soilVocPpm: env.soilVocPpm,
    effectiveTempSumDD: env.effectiveTempSumDD,
    beetleTrapCount: env.beetleTrapCount,
    beetleAttackProbPct: env.beetleAttackProbPct,
    earlySoilStressLag: nextEarlyLag,
    rootStressLag: nextRootLag,
    trunkStressLag: nextTrunkLag,
    health: nextHealth,
    stressIndex: env.stressIndex,
    treeState,
    statusReason,
    history: nextHistory,
  };
}

export function stepSimulation(
  prev: TelemetryState,
  dtHours: number,
  soil: SoilControls,
  seeds: WeatherSeeds
): { telemetry: TelemetryState; nextSoil: SoilControls } {
  const safeDt = Math.max(0, Math.min(2.0, dtHours));
  const nextTotalHours = prev.totalHours + safeDt;

  // W trybie SUSZA wilgotność gleby samoczynnie spada z każdą godziną symulacji (najpierw płytsze 10 cm, potem 60 cm)
  let nextSoil = soil;
  if (prev.droughtMode && safeDt > 0) {
    nextSoil = {
      soilTemp10: Math.min(45, soil.soilTemp10 + safeDt * 0.38),
      soilTemp60: Math.min(40, soil.soilTemp60 + safeDt * 0.24),
      soilMoisture10: Math.max(0, soil.soilMoisture10 - safeDt * 1.95),
      soilMoisture60: Math.max(0, soil.soilMoisture60 - safeDt * 1.15),
    };
  }

  const healthFactor = prev.health / 100;
  const probe = computeEnvironmentAtHour(
    nextTotalHours,
    nextSoil,
    seeds,
    healthFactor,
    prev.droughtMode,
    prev.earlySoilStressLag,
    prev.rootStressLag,
    prev.trunkStressLag,
    prev.effectiveTempSumDD,
    prev.stressHours,
    prev.beetleInfestation
  );

  // Kaskada opóźnień czasowych (wyprzedzenie diagnostyczne):
  // 1) VOC glebowy, VWC 10 cm, Tensiometr, Biopotencjał: tau ~ 1.4 h
  const kEarly = 1 - Math.exp(-safeDt / 1.4);
  const nextEarlyLag =
    prev.earlySoilStressLag + (probe.stressIndex - prev.earlySoilStressLag) * kEarly;

  // 2) Dendrometr korzenia: tau ~ 4.5 h (reaguje 6–12 h przed pniem)
  const kRoot = 1 - Math.exp(-safeDt / 4.5);
  const nextRootLag =
    prev.rootStressLag + (nextEarlyLag - prev.rootStressLag) * kRoot;

  // 3) Dendrometr pnia (TWD/MDS), Bioimpedancja, Kawitacja: tau ~ 12.5 h
  const kTrunk = 1 - Math.exp(-safeDt / 12.5);
  const nextTrunkLag =
    prev.trunkStressLag + (nextRootLag - prev.trunkStressLag) * kTrunk;

  // Suma temperatur efektywnych (°D powyżej progu 8.3 °C dla kornika drukarza)
  const ddRatePerHour =
    Math.max(0, probe.airTemp5m - 8.3) / 24 * (prev.droughtMode ? 3.2 : 1.35);
  const nextEffectiveDD = Math.min(
    1200,
    prev.effectiveTempSumDD + ddRatePerHour * safeDt
  );

  const isUnfavorable = probe.stressIndex >= 0.42;
  let nextStressHours = prev.stressHours;

  if (isUnfavorable) {
    nextStressHours += safeDt;
  } else if (probe.stressIndex < 0.28 && prev.health > 20) {
    nextStressHours = Math.max(0, nextStressHours - safeDt * 0.65);
  }

  const beetleInfestation = prev.beetleInfestation
    ? prev.health > 2 && (nextStressHours >= 36 || prev.health < 45)
    : nextStressHours >= 72.0;

  const beetleIntensity = beetleInfestation
    ? Math.min(1, prev.beetleIntensity + safeDt * 0.25)
    : Math.max(0, prev.beetleIntensity - safeDt * 0.35);

  let nextHealth = prev.health;
  if (isUnfavorable) {
    const stressDrain = (0.45 + nextTrunkLag * 1.55) * safeDt;
    const beetleDrain = beetleInfestation ? 3.8 * safeDt : 0;
    nextHealth -= stressDrain + beetleDrain;
  } else if (beetleInfestation) {
    nextHealth -= 2.1 * safeDt;
  } else if (probe.stressIndex < 0.25 && prev.health > 15) {
    nextHealth += 0.85 * safeDt;
  }
  nextHealth = Math.max(0, Math.min(100, nextHealth));

  const env = computeEnvironmentAtHour(
    nextTotalHours,
    nextSoil,
    seeds,
    nextHealth / 100,
    prev.droughtMode,
    nextEarlyLag,
    nextRootLag,
    nextTrunkLag,
    nextEffectiveDD,
    nextStressHours,
    beetleInfestation
  );

  const { treeState, statusReason } = evaluateHealthState(
    nextHealth,
    env.stressIndex,
    beetleInfestation
  );

  const lastSample = prev.history[prev.history.length - 1];
  let nextHistory = prev.history;
  if (!lastSample || nextTotalHours - lastSample.totalHours >= 0.25) {
    const sample = buildSample(nextTotalHours, env, nextSoil);
    nextHistory = [...prev.history.slice(-95), sample];
  }

  return {
    nextSoil,
    telemetry: {
      totalHours: nextTotalHours,
      day: env.day,
      hourOfDay: env.hourOfDay,
      droughtMode: prev.droughtMode,
      sunElevation: env.sunElevation,
      sunAzimuthRad: env.sunAzimuthRad,
      solarIntensity: env.solarIntensity,
      airTemp5m: env.airTemp5m,
      airHumidity5m: env.airHumidity5m,
      pressure5m: env.pressure5m,
      imgwTemp: env.imgwTemp,
      imgwHumidity: env.imgwHumidity,
      dendroValueUm: env.dendroValueUm,
      dendroAmplitudeUm: env.dendroAmplitudeUm,
      predictedDendroUm: env.predictedDendroUm,
      trunkScaleDelta: env.trunkScaleDelta,
      rootDendroUm: env.rootDendroUm,
      rootDendroAmplitudeUm: env.rootDendroAmplitudeUm,
      biopotentialMv: env.biopotentialMv,
      bioImpedanceKOhm: env.bioImpedanceKOhm,
      cavitationClicksPerH: env.cavitationClicksPerH,
      soilTensiometerKPa: env.soilTensiometerKPa,
      barkTemp1Sunny: env.barkTemp1Sunny,
      barkTemp2Shaded: env.barkTemp2Shaded,
      vpdKpa: env.vpdKpa,
      throughfallMm: env.throughfallMm,
      soilVocPpm: env.soilVocPpm,
      effectiveTempSumDD: env.effectiveTempSumDD,
      beetleTrapCount: env.beetleTrapCount,
      beetleAttackProbPct: env.beetleAttackProbPct,
      earlySoilStressLag: nextEarlyLag,
      rootStressLag: nextRootLag,
      trunkStressLag: nextTrunkLag,
      health: nextHealth,
      stressIndex: env.stressIndex,
      stressHours: nextStressHours,
      beetleInfestation,
      beetleIntensity,
      treeState,
      statusReason,
      history: nextHistory,
    },
  };
}
