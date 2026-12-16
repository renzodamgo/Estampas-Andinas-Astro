export type RadioProvider = "damiancast";

/** Active radio backend: DamianCast. */
export const RADIO_PROVIDER = "damiancast" as RadioProvider;

/** DamianCast public API and stream endpoints for the Estampas Andinas station. */
export const DAMIANCAST_BASE_URL = "https://radio.estampasandinas.com";
export const DAMIANCAST_STATION = "radio";

export const STATION_INFO_URL = `${DAMIANCAST_BASE_URL}/api/v1/public/stations/${DAMIANCAST_STATION}`;
export const NOW_PLAYING_URL = `${DAMIANCAST_BASE_URL}/api/v1/stations/${DAMIANCAST_STATION}/nowplaying`;
export const HISTORY_URL = `${DAMIANCAST_BASE_URL}/api/v1/stations/${DAMIANCAST_STATION}/history?limit=30`;
export const RECORDINGS_URL = `${DAMIANCAST_BASE_URL}/api/v1/public/stations/${DAMIANCAST_STATION}/recordings?limit=30`;

export const STREAM_URL = `${DAMIANCAST_BASE_URL}/streams/${DAMIANCAST_STATION}/live.aac`;
export const HLS_URL = `${DAMIANCAST_BASE_URL}/streams/${DAMIANCAST_STATION}/live.m3u8`;
export const RADIO_EMBED_URL = `${DAMIANCAST_BASE_URL}/embed/${DAMIANCAST_STATION}`;
export const RADIO_PUBLIC_PAGE_URL = `${DAMIANCAST_BASE_URL}/listen/${DAMIANCAST_STATION}`;

export const WHATSAPP_URL =
  "https://wa.me/51964624589?text=Hola%2C%20quisiera%20mandar%20un%20mensaje";
