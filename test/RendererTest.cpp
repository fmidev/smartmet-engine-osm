// ======================================================================
/*!
 * \brief Tests for rendering maps and cutting vector tiles
 *
 * The dataset is written by the fixture: one PMTiles file with the single
 * tile 0/0/0, which has the layer "land" with one square polygon.
 */
// ======================================================================

#include "Config.h"
#include "MvtTile.h"
#include "Renderer.h"
#include "Scene.h"
#include "Style.h"
#include "TileStore.h"

#define BOOST_TEST_MODULE RendererTest
#include <boost/test/included/unit_test.hpp>
#include <gis/Box.h>
#include <gis/SpatialReference.h>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <unistd.h>
#include <vector>

using namespace SmartMet::Engine::OSM;

namespace
{
void putU64(std::string& b, std::size_t pos, uint64_t v)
{
  for (int i = 0; i < 8; ++i)
    b[pos + i] = static_cast<char>((v >> (8 * i)) & 0xFF);
}

// A PMTiles file with the uncompressed tile 0/0/0 only
std::string pmtiles(const std::string& tile)
{
  // One directory entry: count, tile id, run length, length, offset + 1
  std::string root{'\x01', '\x00', '\x01'};
  for (uint64_t v = tile.size(); true; v >>= 7)
  {
    root += static_cast<char>(v >= 0x80 ? ((v & 0x7F) | 0x80) : v);
    if (v < 0x80)
      break;
  }
  root += '\x01';

  std::string header(127, '\0');
  std::memcpy(header.data(), "PMTiles", 7);
  header[7] = 3;
  putU64(header, 8, 127);                       // root directory offset
  putU64(header, 16, root.size());              // root directory length
  putU64(header, 40, 127 + root.size());        // leaf directories offset
  putU64(header, 56, 127 + root.size());        // tile data offset
  putU64(header, 64, tile.size());              // tile data length
  putU64(header, 72, 1);
  putU64(header, 80, 1);
  putU64(header, 88, 1);
  header[97] = 1;  // no internal compression
  header[98] = 1;  // no tile compression
  header[99] = 1;  // MVT
  return header + root + tile;
}

void write(const std::filesystem::path& path, const std::string& content)
{
  std::ofstream out(path, std::ios::binary | std::ios::trunc);
  out << content;
}

// The data, the styles and the configuration are written into a temporary directory
struct Files
{
  Files()
      : dir(std::filesystem::temp_directory_path() /
            ("osm_renderer_" + std::to_string(::getpid())))
  {
    std::filesystem::create_directories(dir / "data");
    std::filesystem::create_directories(dir / "styles");

    Mvt::Feature square;
    square.type = Mvt::GeomType::Polygon;
    square.parts.push_back({{1024, 1024}, {3072, 1024}, {3072, 3072}, {1024, 3072}, {1024, 1024}});
    Mvt::Layer land;
    land.name = "land";
    land.features.push_back(square);
    Mvt::Tile tile;
    tile.layers.push_back(land);
    write(dir / "data" / "world.pmtiles", pmtiles(Mvt::encode(tile)));

    write(dir / "styles" / "land.json",
          R"({"layers": [{"id": "land", "type": "fill", "source-layer": "land",
                          "paint": {"fill-color": "#00ff00"}}]})");
    write(dir / "styles" / "nolayers.json",
          R"({"layers": [{"id": "nothing", "type": "fill",
                          "paint": {"fill-color": "#ff0000"}}]})");
    write(dir / "styles" / "background.json",
          R"({"layers": [{"id": "background", "type": "background",
                          "paint": {"background-color": "#0000ff"}}]})");

    std::ofstream out(dir / "osm.conf");
    out << "directory = \"" << (dir / "data").string() << "\";\n"
        << "styles = \"" << (dir / "styles").string() << "\";\n"
        << "min_file_age = 0;\n"
        << "rescan_interval = 0;\n";
  }
  ~Files() { std::filesystem::remove_all(dir); }

  std::filesystem::path dir;
};

struct Fixture
{
  Fixture()
      : config((files.dir / "osm.conf").string()),
        store(config),
        styles(config.styleDirectory()),
        renderer(store, styles, config.decodedCacheBytes())
  {
    store.rescan();
  }

  // The whole world in Web Mercator as an image of 256 x 256 pixels
  ScenePtr render(const MapOptions& options) const
  {
    const double r = 20037508.342789244;
    return renderer.render(
        options, Fmi::SpatialReference("EPSG:3857"), Fmi::Box(-r, -r, r, r, 256, 256));
  }

  Files files;
  Config config;
  TileStore store;
  StyleStore styles;
  Renderer renderer;
};

std::string path_data(const Scene& scene)
{
  for (const auto& element : scene.elements)
    if (element.tag == "path")
      for (const auto& [name, value] : element.attributes)
        if (name == "d")
          return value;
  return "none";
}

}  // namespace

BOOST_FIXTURE_TEST_CASE(fill_layer_is_rendered, Fixture)
{
  MapOptions options;
  options.dataset = "world";
  options.style = "land";
  auto scene = render(options);
  BOOST_CHECK_EQUAL(scene->tiles, 1U);
  BOOST_CHECK_EQUAL(path_data(*scene), "M64 64L192 64 192 192 64 192Z");
}

BOOST_FIXTURE_TEST_CASE(precision_out_of_range, Fixture)
{
  // The number of decimals comes from the product definition as such
  MapOptions options;
  options.dataset = "world";
  options.style = "land";
  options.precision = -1;
  BOOST_CHECK_EQUAL(path_data(*render(options)), "M64 64L192 64 192 192 64 192Z");
  options.precision = 30;
  BOOST_CHECK_EQUAL(path_data(*render(options)), "M64 64L192 64 192 192 64 192Z");
}

BOOST_FIXTURE_TEST_CASE(overzoomed_tile_after_rendering_without_source_layers, Fixture)
{
  // The style reads the data but uses none of its layers, so the tile is decoded without
  // layers. A background only style reads no data at all.
  MapOptions options;
  options.dataset = "world";
  options.style = "nolayers";
  BOOST_CHECK_EQUAL(render(options)->tiles, 1U);
  options.style = "background";
  BOOST_CHECK_EQUAL(render(options)->tiles, 0U);

  // A tile below the last zoom level of the data is cut from all the layers of its ancestor
  auto data = renderer.getVectorTile("world", 1, 0, 0);
  BOOST_REQUIRE(data.has_value());
  auto tile = Mvt::decode(*data);
  BOOST_REQUIRE(tile.layer("land") != nullptr);
  BOOST_CHECK_EQUAL(tile.layer("land")->features.size(), 1U);
}
