// Generates the MapLibre styles of the SmartMet OSM engine.
//
// protomaps-*  The five Protomaps basemap flavors as published, with the fixes
//              for the data (fixData) below.
// versatiles-* VersaTiles themes built for the Protomaps schema, among them
//              Positron and Dark Matter lookalikes (positrino) which are
//              classic backgrounds for data visualization. MIT licensed.
// meteo-*      Backgrounds for meteorological data derived from the Protomaps
//              flavors: only land, water, subtle landcover, borders, major roads
//              and place names, with muted colours which do not compete with
//              the data drawn on top. The background colour is the sea colour
//              so that the polar areas outside Web Mercator look like sea.
// meteo-*-nls  The meteo styles with Finland from the National Land Survey of
//              Finland (NLS, Maanmittauslaitos) tiles of fmidev/fmi-nls-tiles:
//              roads by class at every zoom, maakunta boundaries, lakes and
//              place names chosen by NLS. A second dataset "nls" is needed.
// coastline-*  Transparent overlays of the sea coastline (the outline of the
//              land polygons) and optionally the shores of lakes and other
//              inland water, to be drawn on top of weather data.
//
// The styles are for the Protomaps basemap tile schema (Protomaps daily builds).
// Map design: CC0 (Protomaps), code BSD-3-Clause.
//
// finland-near.geojson is Finland and Åland extended by 1.2° and simplified by 0.05°,
// the area of fix 4 below.
//
// finland.geojson is the area where the NLS data replaces the Protomaps data and where
// the Finnish place types are corrected, for "within" expressions: Finland and Åland
// from Natural Earth 10m admin 0 countries 3.0.0 (public domain), extended by 0.08°
// to the sea but not into the neighbouring countries, simplified by 0.004°:
//
// ogr2ogr -f GeoJSON fin.geojson ne_10m_admin_0_countries.shp -dialect sqlite -sql \
//   "SELECT ST_SimplifyPreserveTopology(ST_Difference(ST_Buffer(ST_Union(f.geometry), 0.08),
//    (SELECT ST_Union(geometry) FROM ne_10m_admin_0_countries
//     WHERE ADM0_A3 IN ('SWE','NOR','RUS','EST'))), 0.004) AS geometry
//    FROM ne_10m_admin_0_countries f WHERE f.ADM0_A3 IN ('FIN','ALD')" \
//   -lco COORDINATE_PRECISION=4
//
// Usage: npm install && node generate.mjs <outputdir>

import { layers, namedFlavor } from "@protomaps/basemaps";
import { protomaps as versatiles } from "@versatiles/style/protomaps";
import { convertFilter, validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import fs from "fs";

const out = process.argv[2] ?? ".";
const SOURCE = "protomaps";
const NLS = "nls";

const FINLAND = JSON.parse(fs.readFileSync(new URL("./finland.geojson", import.meta.url), "utf8"));
const IN_FINLAND = ["within", FINLAND];
const OUTSIDE_FINLAND = ["!", IN_FINLAND];
const NEAR_FINLAND = [
  "within",
  JSON.parse(fs.readFileSync(new URL("./finland-near.geojson", import.meta.url), "utf8")),
];

// Is the filter in the legacy syntax (["==", "kind", "x"], ["!has", "y"])?
function isLegacyFilter(f) {
  if (!Array.isArray(f) || f.length === 0) return false;
  const [op, ...args] = f;
  if (["all", "any", "none"].includes(op)) return args.some(isLegacyFilter);
  if (["!has", "!in"].includes(op)) return true;
  if (["==", "!=", "<", "<=", ">", ">=", "in"].includes(op)) return typeof args[0] === "string";
  return false;
}

// A filter in the expression syntax, legacy filters cannot be combined with expressions
function expressionFilter(filter) {
  return isLegacyFilter(filter) ? convertFilter(filter) : filter;
}

// Add a condition to the filter of a layer
function addFilter(layer, condition) {
  layer.filter = layer.filter ? ["all", expressionFilter(layer.filter), condition] : condition;
}

// ----------------------------------------------------------------------
// Fixes for the Protomaps data, see BRAINSTORM-3548:
//
// 1. Region boundaries come from Natural Earth below zoom 6 and from OpenStreetMap
//    from zoom 6. The Natural Earth lines are outdated (Finnish municipalities
//    belonging to their former regions) and jump when zooming in, hence region
//    boundaries are drawn from zoom 6 only.
// 2. Disputed country borders (Crimea, Kashmir, Western Sahara...) are drawn with
//    a dashed line of their own, boundaries_country_disputed. An installation may
//    hide them with exclude: ["boundaries*disputed"].
// 3. Finnish OSM data tags the districts (kaupunginosa, Vuosaari) place=suburb and
//    their parts (osa-alue, Meri-Rastila) place=quarter, which Protomaps classifies
//    as neighbourhood (from zoom 13) and macrohood (from zoom 11). In Finland the
//    macrohoods are hence drawn from zoom 13 only, below the neighbourhoods.
// 4. Protomaps chooses the places of the low zoom levels by population relative to
//    the surroundings, so small towns of sparsely populated regions are shown early:
//    Svetogorsk (16 000 inhabitants) at zoom 6 next to Imatra (25 000), which appears
//    at zoom 8. Near Finland the localities below zoom 7 hence need 50 000 inhabitants,
//    consistently on both sides of the border and with the NLS names, which add the
//    municipal centres (kuntakeskukset) at zoom 7.
// ----------------------------------------------------------------------

function fixData(ls) {
  const out = [];
  for (const l of ls) {
    if (l.id === "boundaries") {
      out.push({ ...l, filter: expressionFilter(l.filter), minzoom: Math.max(6, l.minzoom ?? 0) });
    } else if (l.id === "boundaries_country") {
      const country = ["<=", ["coalesce", ["get", "kind_detail"], 99], 2];
      const disputed = ["==", ["get", "disputed"], true];
      out.push({ ...l, filter: ["all", country, ["!", disputed]] });
      out.push({
        ...l,
        id: "boundaries_country_disputed",
        filter: ["all", country, disputed],
        paint: { ...l.paint, "line-dasharray": [1, 3] },
      });
    } else if (l.id === "places_locality") {
      out.push({
        ...l,
        filter: [
          "all",
          expressionFilter(l.filter),
          [
            "any",
            [">=", ["zoom"], 7],
            [">=", ["coalesce", ["get", "population"], 0], 50000],
            ["!", NEAR_FINLAND],
          ],
        ],
      });
    } else if (l.id === "places_subplace") {
      const macrohood = ["==", ["get", "kind"], "macrohood"];
      out.push({
        ...l,
        id: "places_subplace_macrohood_fi",
        minzoom: 13,
        filter: ["all", macrohood, IN_FINLAND],
      });
      out.push({
        ...l,
        filter: [
          "all",
          ["in", ["get", "kind"], ["literal", ["neighbourhood", "macrohood"]]],
          ["!", ["all", macrohood, IN_FINLAND]],
        ],
      });
    } else out.push(l);
  }
  return out;
}

function style(name, title, flavor, lang, filter, tune) {
  let ls = layers(SOURCE, flavor, { lang });
  if (filter) ls = ls.filter((l) => filter.includes(l.id));
  ls = fixData(ls);
  if (tune) ls = tune(ls);
  return {
    version: 8,
    name: title,
    metadata: {
      "smartmet:description": `${title}, generated by generate.mjs from @protomaps/basemaps 5.7.2`,
      "smartmet:license": "Map design CC0-1.0 (Protomaps), code BSD-3-Clause",
      "smartmet:schema": "protomaps",
    },
    glyphs: "https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf",
    sprite: `https://protomaps.github.io/basemaps-assets/sprites/v4/${flavor === undefined ? "light" : name.replace(/^.*-/, "")}`,
    sources: {
      [SOURCE]: { type: "vector", attribution: "© OpenStreetMap contributors" },
    },
    layers: ls,
  };
}

function write(name, doc) {
  const errors = validateStyleMin(doc).filter((e) => !/glyphs|sprite|url/.test(e.message));
  if (errors.length > 0)
    throw new Error(`${name}: ${errors.map((e) => e.message).join("; ")}`);
  // The Finland polygon on one line
  const json = JSON.stringify(doc, (k, v) => (v === FINLAND ? "@FINLAND@" : v), 1).replaceAll(
    '"@FINLAND@"',
    JSON.stringify(FINLAND)
  );
  fs.writeFileSync(`${out}/${name}.json`, json + "\n");
}

// The published flavors
for (const f of ["light", "dark", "white", "grayscale", "black"])
  write(`protomaps-${f}`, style(`protomaps-${f}`, `Protomaps ${f}`, namedFlavor(f), "en"));

// VersaTiles themes for the Protomaps schema

for (const theme of ["positrino", "positrino-dark", "gray", "gray-dark", "muted", "colorful"]) {
  const doc = versatiles({
    theme,
    urls: { protomaps: "pmtiles://protomaps" },
    projection: "mercator",
    sky: false,
    light: false,
  });
  doc.name = `VersaTiles ${theme}`;
  doc.metadata = {
    ...(doc.metadata ?? {}),
    "smartmet:description": `VersaTiles ${theme} theme for the Protomaps schema, generated by generate.mjs from @versatiles/style 7.0.1`,
    "smartmet:license": "MIT (VersaTiles)",
    "smartmet:schema": "protomaps",
  };
  write(`versatiles-${theme}`, doc);
}

// Meteorological backgrounds

const METEO_LAYERS = [
  "background",
  "earth",
  "landcover",
  "water",
  "water_river",
  "boundaries",
  "boundaries_country",
  "boundaries_country_disputed",
  "roads_highway",
  "roads_major",
  "water_label_ocean",
  "water_label_lakes",
  "places_region",
  "places_locality",
  "places_country",
];

function set(ls, id, section, prop, value) {
  const l = ls.find((x) => x.id === id);
  if (l) {
    l[section] = l[section] ?? {};
    l[section][prop] = value;
  }
}

const HIGHWAY_WIDTH = ["interpolate", ["exponential", 1.6], ["zoom"], 3, 0.3, 6, 0.6, 10, 1.2, 14, 3];
const MAJOR_WIDTH = ["interpolate", ["exponential", 1.6], ["zoom"], 6, 0.3, 8, 0.5, 12, 1.0, 16, 3];

function meteo(c) {
  return (ls) => {
    // Borders are important for orientation, roads only faintly visible
    set(ls, "boundaries_country", "paint", "line-color", c.border);
    set(ls, "boundaries_country", "paint", "line-width",
      ["interpolate", ["linear"], ["zoom"], 0, 0.6, 6, 1.0, 10, 1.6]);
    set(ls, "boundaries", "paint", "line-color", c.boundary);
    set(ls, "boundaries_country_disputed", "paint", "line-color", c.border);
    set(ls, "boundaries_country_disputed", "paint", "line-width",
      ["interpolate", ["linear"], ["zoom"], 0, 0.6, 6, 1.0, 10, 1.6]);
    // Roads from the first zoom levels the data has them: motorways from zoom 3,
    // trunk roads (valtatiet) from 6 and primary roads from 7
    set(ls, "roads_highway", "paint", "line-width", HIGHWAY_WIDTH);
    ls.find((l) => l.id === "roads_highway").minzoom = 3;
    set(ls, "roads_major", "paint", "line-width", MAJOR_WIDTH);
    ls.find((l) => l.id === "roads_major").minzoom = 6;
    set(ls, "landcover", "paint", "fill-opacity", c.landcoverOpacity);
    // One line names: the English name if there is one, the local name otherwise
    for (const l of ls)
      if (l.type === "symbol" && l.layout?.["text-field"])
        l.layout["text-field"] = ["coalesce", ["get", "name:en"], ["get", "name"]];
    return ls.map((l) => ({ ...l, paint: { ...l.paint } }));
  };
}

// Light grey land and pale blue sea, for colourful data such as precipitation
const LIGHT = {
  earth: "#f0efeb",
  water: "#cfdfe8",
  boundary: "#c3c3c3",
  border: "#8c8c8c",
  road: "#e2dcd2",
  label: "#4a4a4a",
  minorlabel: "#8a8a8a",
  countrylabel: "#7a7a7a",
  waterlabel: "#7c94a8",
  halo: "#ffffff",
  landcoverOpacity: 0.35,
  landcover: { ...namedFlavor("light").landcover },
};

// Dark land and sea for radar, satellite and dark user interfaces
const DARK = {
  earth: "#2b2d30",
  water: "#181b20",
  boundary: "#4d5157",
  border: "#868b93",
  road: "#3a3d42",
  label: "#c9cdd3",
  minorlabel: "#8a8f96",
  countrylabel: "#9aa0a8",
  waterlabel: "#5d7387",
  halo: "#16181b",
  landcoverOpacity: 0.25,
  landcover: { ...namedFlavor("dark").landcover },
};

// White land, light grey sea, for print and strongly coloured data
const WHITE = {
  earth: "#ffffff",
  water: "#e3e8ec",
  boundary: "#cfcfcf",
  border: "#9a9a9a",
  road: "#ecebe8",
  label: "#454545",
  minorlabel: "#9a9a9a",
  countrylabel: "#8a8a8a",
  waterlabel: "#8a9aa8",
  halo: "#ffffff",
  landcoverOpacity: 0.0,
  // The white flavor has no landcover colours; the layer is transparent anyway
  landcover: { ...namedFlavor("light").landcover },
};

// ----------------------------------------------------------------------
// Finland from the NLS tiles (https://github.com/fmidev/fmi-nls-tiles), the rest of the
// world from Protomaps. Inside Finland the Protomaps roads, region boundaries and place
// names are replaced by the NLS ones: the main roads are there at every zoom level, the
// maakunta boundaries are current, and the names are those NLS shows at each scale,
// the maakuntakeskukset first. The NLS names are placed before the Protomaps names, so
// the Finnish places win over the names across the border.
//
// The NLS attributes are NLS's own: Kohdeluokk (feature class), Tieluokka (road class
// 1 valtatie, 2 kantatie, 3 seututie, 9 ferry), placetype, scalerelev (the scale at
// which NLS shows the name, 8000000 for the maakuntakeskukset), Asukasluok (population
// class) and spelling_<language>.
// ----------------------------------------------------------------------

// The name in the place's own language: Helsinki, Mariehamn, Jakobstad
const NLS_NAME = [
  "coalesce",
  ["get", ["concat", "spelling_", ["get", "language"]]],
  ["get", "spelling_fin"],
  ["get", "spelling_swe"],
  ["get", "spelling_sme"],
  ["get", "spelling_smn"],
  ["get", "spelling_sms"],
];

const NOT_FERRY = [
  "!",
  [
    "any",
    ["==", ["get", "Tieluokka"], 9],
    ["in", ["get", "Kohdeluokk"], ["literal", [12151, 12152]]],
  ],
];
const roadClass = (cls) => ["all", NOT_FERRY, ["==", ["coalesce", ["get", "Tieluokka"], 4], cls]];

function withNLS(doc, c, title) {
  doc.name = title;
  doc.metadata["smartmet:description"] = `${title}, generated by generate.mjs`;
  doc.metadata["smartmet:license"] =
    "Map design CC0-1.0 (Protomaps), code BSD-3-Clause; data © Maanmittauslaitos CC BY 4.0";
  doc.metadata["smartmet:schema"] = "protomaps+nls";
  doc.sources[NLS] = {
    type: "vector",
    url: "pmtiles://nls",
    attribution: "© Maanmittauslaitos",
  };

  // Protomaps data outside Finland only
  for (const l of doc.layers)
    if (["roads_highway", "roads_major", "boundaries", "places_locality", "places_region"].includes(l.id))
      addFilter(l, OUTSIDE_FINLAND);

  const road = (id, cls, minzoom, width) => ({
    id,
    type: "line",
    source: NLS,
    "source-layer": "tiet",
    minzoom,
    filter: roadClass(cls),
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-color": c.road, "line-width": width },
  });
  const boundaries = doc.layers.find((l) => l.id === "boundaries");
  const nls = {
    water: [
      {
        id: "nls_lakes",
        type: "fill",
        source: NLS,
        "source-layer": "vesi",
        filter: ["!=", ["get", "Kohdeluokk"], 36211],
        paint: { "fill-color": c.water },
      },
    ],
    roads: [
      road("nls_roads_regional", 3, 8, MAJOR_WIDTH),
      road("nls_roads_main", 2, 6, MAJOR_WIDTH),
      road("nls_roads_trunk", 1, 3, HIGHWAY_WIDTH),
    ],
    boundaries: [
      {
        id: "nls_boundaries_maakunta",
        type: "line",
        source: NLS,
        "source-layer": "rajat",
        filter: ["==", ["get", "Kohdeluokk"], 84115],
        layout: { "line-join": "round" },
        paint: { ...boundaries.paint, "line-color": c.boundary },
      },
    ],
    places: [
      {
        id: "nls_places",
        type: "symbol",
        source: NLS,
        "source-layer": "nimisto",
        minzoom: 3,
        filter: ["in", ["floor", ["/", ["get", "placetype"], 1000000]], ["literal", [3, 4]]],
        layout: {
          "icon-image": ["step", ["zoom"], "townspot", 8, ""],
          "icon-size": 0.7,
          "text-field": NLS_NAME,
          "text-font": [
            "case",
            [">=", ["get", "scalerelev"], 4500000],
            ["literal", ["Noto Sans Medium"]],
            ["literal", ["Noto Sans Regular"]],
          ],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            ["match", ["get", "scalerelev"], 8000000, 12, 4500000, 11, 10],
            10,
            ["match", ["get", "scalerelev"], 8000000, 17, 4500000, 15, 2000000, 13, 12],
          ],
          "symbol-sort-key": [
            "-",
            0,
            ["+", ["get", "scalerelev"], ["*", 1000, ["coalesce", ["get", "Asukasluok"], 0]]],
          ],
          "text-variable-anchor": ["left", "right", "top", "bottom"],
          "text-radial-offset": 0.4,
          "text-max-width": 8,
        },
        paint: {
          "text-color": c.label,
          "text-halo-color": c.halo,
          "text-halo-width": 1,
        },
      },
    ],
  };

  const out = [];
  for (const l of doc.layers) {
    out.push(l);
    if (l.id === "water") out.push(...nls.water);
    if (l.id === "boundaries") out.push(...nls.boundaries);
    if (l.id === "roads_major") out.push(...nls.roads);
  }
  out.push(...nls.places);  // the last layer is placed first
  doc.layers = out;
  return doc;
}

for (const [name, base, colors] of [
  ["meteo-light", "light", LIGHT],
  ["meteo-dark", "dark", DARK],
  ["meteo-white", "white", WHITE],
]) {
  const tune = meteo(colors);
  const flavor = {
    ...namedFlavor(base),
    background: colors.water,
    earth: colors.earth,
    water: colors.water,
    boundaries: colors.boundary,
    highway: colors.road,
    major: colors.road,
    city_label: colors.label,
    city_label_halo: colors.halo,
    subplace_label: colors.label,
    subplace_label_halo: colors.halo,
    state_label: colors.minorlabel,
    state_label_halo: colors.halo,
    country_label: colors.countrylabel,
    ocean_label: colors.waterlabel,
    landcover: colors.landcover,
  };
  const title = `Meteorological background, ${base}`;
  const doc = style(name, title, flavor, "en", METEO_LAYERS, tune);
  doc.sprite = `https://protomaps.github.io/basemaps-assets/sprites/v4/${base}`;
  write(name, doc);
  write(`${name}-nls`, withNLS(structuredClone(doc), colors, `${title}, Finland from NLS`));
}

// Coastline overlays. The outline of the land polygons is the sea coastline; the
// renderer does not stroke the edges where polygons are cut at tile boundaries.
// Lakes are kind "lake" at low zooms (Natural Earth) and "water" from OSM. The OSM water
// polygons include river and canal areas too, which kind_detail tells apart: only lake
// shores are drawn, not river banks.

const COASTLINE_WIDTH = ["interpolate", ["linear"], ["zoom"], 0, 0.5, 6, 0.8, 12, 1.2];
const SHORE_WIDTH = ["interpolate", ["linear"], ["zoom"], 0, 0.4, 6, 0.6, 12, 1.0];
const NOT_LAKES = ["river", "stream", "canal", "ditch", "drain", "basin"];
const LAKE_FILTER = [
  "all",
  ["==", ["geometry-type"], "Polygon"],
  [
    "any",
    ["==", ["get", "kind"], "lake"],
    [
      "all",
      ["==", ["get", "kind"], "water"],
      ["!", ["in", ["coalesce", ["get", "kind_detail"], ""], ["literal", NOT_LAKES]]],
    ],
  ],
];

function coastline(name, title, color, lakes) {
  const ls = [
    {
      id: "coastline",
      type: "line",
      source: SOURCE,
      "source-layer": "earth",
      paint: { "line-color": color, "line-width": COASTLINE_WIDTH },
    },
  ];
  if (lakes)
    ls.push({
      id: "shoreline",
      type: "line",
      source: SOURCE,
      "source-layer": "water",
      filter: LAKE_FILTER,
      paint: { "line-color": color, "line-width": SHORE_WIDTH },
    });
  return {
    version: 8,
    name: title,
    metadata: {
      "smartmet:description": `${title}, transparent overlay, generated by generate.mjs`,
      "smartmet:license": "CC0-1.0",
      "smartmet:schema": "protomaps",
    },
    sources: {
      [SOURCE]: { type: "vector", attribution: "© OpenStreetMap contributors" },
    },
    layers: ls,
  };
}

for (const [variant, color] of [
  ["black", "#000000"],
  ["white", "#ffffff"],
  ["gray", "#606060"],
]) {
  write(`coastline-${variant}`, coastline(`coastline-${variant}`, `Coastline, ${variant}`, color, false));
  write(
    `coastline-lakes-${variant}`,
    coastline(`coastline-lakes-${variant}`, `Coastline and lake shores, ${variant}`, color, true)
  );
}
