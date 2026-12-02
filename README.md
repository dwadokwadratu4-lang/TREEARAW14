# 🌲 System Monitoringu Świerka v.14 – Cyfrowy Bliźniak 3D / WebAR

Interaktywna symulacja 3D i wizualizacja telemetryczna **Cyfrowego Bliźniaka Świerka (Digital Twin)** działająca bezpośrednio w przeglądarce (**Three.js / WebGL / WebAR**). Projekt prezentuje zaawansowany system wczesnego wykrywania stresu wodnego oraz ryzyka gradacji kornika drukarza (*Ips typographus*) oparty na **14 kanałach pomiarowych** oraz układzie **ESP32-S3**.

🔗 **Uruchom aplikację na żywo (Live Demo):** [https://vercel.app](https://vercel.app)

---

## 🎯 Główne funkcje projektu

* **14 Profesjonalnych Kanałów Telemetrycznych (3 grupy diagnostyczne):**
  * **Badania Bezpośrednie (fizjologia drzewa):** TWD/MDS dendrometr pnia (`µm`), dendrometr korzenia (wyprzedzenie 6–12 h), biopotencjał pnia/korzenia (`mV`, wyprzedzenie względem Sap Flow o 90 min), bioimpedancja pnia (`kΩ`, korelacja r = 0,88) oraz kawitacja akustyczna (`klik/h`, sygnał na 5–7 dni przed inwazją).
  * **Badania Pośrednie (gleba i mikroklimat):** VWC gleby na głębokości `10 cm` i `60 cm`, tensjometr gleby (`kPa`, próg `-80 kPa`), temperatura kory po stronie N/S, deficyt ciśnienia pary wodnej VPD (`kPa`), opad podkoronowy (`mm`) oraz VOC glebowy – etylen/CO₂ (`ppm`, wyprzedzenie 48 h przed TWD).
  * **Badania Kontekstowe (ryzyko kornika):** Suma temperatur efektywnych (`°D` – okno rójki) oraz odłowy w pułapce feromonowej wraz z wyliczeniem prawdopodobieństwa ataku `P(atak) %`.
* **Pułapka Feromonowa 3D i Przekrój Gleby:** Trójwymiarowy przekrój strefy korzeniowej (10 cm / 60 cm) oraz model leśnej pułapki feromonowej na korniki reagujący na symulację suszy i temperatury.
* **Głębia Ostrości (DoF) i Żywy Las:** Fotograficzny efekt rozmycia tła (*BokehPass*) skupiony na osi pnia drzewa, przelatujący dzięcioł czerwonoczuby, jeż na polanie oraz humorystyczny akcent podczas suszy (leśny krasnal podlewający korzenie wodą).
* **Tryb 3D oraz WebAR + PWA:** Swobodny podgląd na monitorze i smartfonie, tryb rozszerzonej rzeczywistości (AR) na znaczniku oraz pełnoekranowa instalacja na telefonie (PWA).

## 🛠️ Technologie

* **Frontend & Grafika 3D:** React, TypeScript, Vite, Three.js (Post-processing BokehPass, proceduralne modele 3D)
* **Rozszerzona Rzeczywistość & Audio:** WebAR, Web Audio API, PWA
* **Koncepcja sprzętowa IoT:** ESP32-S3-R8N16
* **Wdrożenie:** GitHub + Vercel

---

## 🇬🇧 English Summary

**Spruce Monitoring System v.14 – 3D / WebAR Digital Twin** is an interactive browser-based 3D & WebAR telemetry visualization built with Three.js. It models early drought stress detection and European spruce bark beetle (*Ips typographus*) attack probability across **14 scientific measurement channels** (direct physiological sensors, soil/microclimate probes, and a 3D pheromone trap).

Features real-time drought simulation, soil cross-section visualization, dynamic Depth of Field (DoF) post-processing, procedural Web Audio soundscapes, and full-screen PWA support.

---

## 👤 Autor / Author

**Artur Wierzbicki**  
*Koncepcja, projekt i realizacja / Concept, Design & Development*  
🔗 LinkedIn: [://linkedin.com](https://linkedin.com)

📄 Licencja / License: **MIT**
