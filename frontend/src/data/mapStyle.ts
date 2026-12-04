import type { StyleSpecification } from 'maplibre-gl';

// Helsinki drawn in the brand's own ink: the sea is the stage, the land is one
// step raised, streets are hairlines. Nothing on the map is brighter than a pin.
// Tiles: OpenFreeMap (OpenMapTiles schema, OpenStreetMap data), no API key.

const LINE = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false] as const;
const POLY = ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false] as const;
const roadClass = (classes: string[]) =>
  ['all', LINE, ['match', ['get', 'class'], classes, true, false]] as unknown as maplibregl.FilterSpecification;

export const MAP_ATTRIBUTION = '© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap';

export const greenlightMapStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    omt: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    },
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#161B18' } },
    {
      id: 'green',
      type: 'fill',
      source: 'omt',
      'source-layer': 'landcover',
      filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false],
      paint: { 'fill-color': '#151B18' },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'omt',
      'source-layer': 'park',
      paint: { 'fill-color': '#151B18' },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'omt',
      'source-layer': 'water',
      filter: POLY as unknown as maplibregl.FilterSpecification,
      paint: { 'fill-color': '#0B0D0C' },
    },
    {
      id: 'building',
      type: 'fill',
      source: 'omt',
      'source-layer': 'building',
      minzoom: 13,
      paint: {
        'fill-color': '#1A1F1C',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 14.5, 1],
      },
    },
    {
      id: 'pier',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      filter: roadClass(['pier']),
      paint: { 'line-color': '#141816', 'line-width': 2 },
    },
    {
      id: 'rail',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 11,
      filter: roadClass(['rail']),
      paint: { 'line-color': '#2A312D', 'line-width': 1, 'line-dasharray': [4, 3] },
    },
    {
      id: 'road-minor',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: roadClass(['minor', 'service']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#2B332F',
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 0.4, 14, 1, 17, 5],
      },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 9,
      filter: roadClass(['primary', 'secondary', 'tertiary', 'trunk']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#39423D',
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 9, 0.5, 13, 1.6, 17, 9],
      },
    },
    {
      id: 'road-motorway',
      type: 'line',
      source: 'omt',
      'source-layer': 'transportation',
      minzoom: 6,
      filter: roadClass(['motorway']),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#434D47',
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, 0.5, 13, 2.2, 17, 11],
      },
    },
    {
      id: 'place-district',
      type: 'symbol',
      source: 'omt',
      'source-layer': 'place',
      minzoom: 11,
      filter: ['match', ['get', 'class'], ['suburb', 'quarter', 'neighbourhood'], true, false],
      layout: {
        'text-field': ['coalesce', ['get', 'name:fi'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 15, 13],
        'text-transform': 'uppercase',
        'text-letter-spacing': 0.14,
        'text-max-width': 7,
      },
      paint: {
        'text-color': '#7C857E',
        'text-halo-color': '#0B0D0C',
        'text-halo-width': 1.2,
      },
    },
  ],
};

// The same map on paper, for our own console: land is the page, water a pale grey-blue, streets white.
// Made from the ink style by swapping each tone, so the two can never drift apart in structure.
const ON_PAPER: Record<string, string> = {
  '#161B18': '#EFECE3',
  '#151B18': '#E3E8DA',
  '#0B0D0C': '#D3DDE0',
  '#1A1F1C': '#E3DFD3',
  '#141816': '#EFECE3',
  '#2A312D': '#CDC8BA',
  '#2B332F': '#FDFCF9',
  '#39423D': '#FFFFFF',
  '#434D47': '#FFFFFF',
  '#7C857E': '#6B716B',
};

export const paperMapStyle: StyleSpecification = JSON.parse(
  JSON.stringify(greenlightMapStyle).replace(/#[0-9A-Fa-f]{6}/g, (hex) => ON_PAPER[hex.toUpperCase()] ?? ON_PAPER[hex] ?? hex)
);
// On paper the label's halo is the land colour, not ink.
for (const layer of paperMapStyle.layers) {
  if (layer.type === 'symbol' && layer.paint) (layer.paint as Record<string, unknown>)['text-halo-color'] = '#EFECE3';
}
