// ======================================================================
/*!
 * \brief MapLibre/Mapbox GL style documents
 *
 * The styles are read from the configured style directory, one style per
 * JSON file, and named after the file. Only the parts relevant to server
 * side rendering are parsed: vector sources and background, fill, line,
 * circle and symbol layers. Layers of other kinds of sources (GeoJSON,
 * raster) are skipped.
 */
// ======================================================================

#pragma once

#include "Expression.h"
#include <json/value.h>
#include <cstdint>
#include <filesystem>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace SmartMet
{
namespace Engine
{
namespace OSM
{
enum class LayerType
{
  Background,
  Fill,
  Line,
  Symbol,
  Circle,
  Other
};

// A vector source of a style. The renderer maps it to a dataset, see Renderer.h.
struct StyleSource
{
  std::string id;
  std::string url;   // TileJSON or pmtiles:// URL, or the first tile URL
  int minzoom = 0;   // no tiles below this zoom level
  int maxzoom = 30;  // tiles above this zoom level are overzoomed
};

struct StyleLayer
{
  std::string id;
  LayerType type = LayerType::Other;
  std::string source;  // style source id
  std::string sourceLayer;
  double minzoom = 0;
  double maxzoom = 24;
  bool visible = true;
  std::optional<Expression> filter;
  std::map<std::string, Expression> paint;
  std::map<std::string, Expression> layout;

  const Expression* paintProperty(const std::string& name) const;
  const Expression* layoutProperty(const std::string& name) const;

  bool isVisibleAt(double zoom) const { return visible && zoom >= minzoom && zoom < maxzoom; }
};

class Style
{
 public:
  explicit Style(const std::filesystem::path& theFile);

  const std::string& name() const { return itsName; }
  const std::string& title() const { return itsTitle; }
  const std::vector<StyleLayer>& layers() const { return itsLayers; }
  const std::set<std::string>& sourceLayers() const { return itsSourceLayers; }

  // The vector sources by id, and the source layers used from each source
  const std::map<std::string, StyleSource>& sources() const { return itsSources; }
  const std::set<std::string>& sourceLayers(const std::string& theSource) const;

  // The original document, for clients rendering the style themselves
  const Json::Value& json() const { return itsJson; }

  std::int64_t modified() const { return itsModified; }

 private:
  std::string itsName;
  std::string itsTitle;
  Json::Value itsJson;
  std::vector<StyleLayer> itsLayers;
  std::set<std::string> itsSourceLayers;
  std::int64_t itsModified = 0;
  std::map<std::string, StyleSource> itsSources;
  std::map<std::string, std::set<std::string>> itsSourceLayersBySource;
};

using StylePtr = std::shared_ptr<const Style>;

// Cache of the styles in a directory, reloaded when the files change
class StyleStore
{
 public:
  explicit StyleStore(std::filesystem::path theDirectory);

  // Throws if there is no such style
  StylePtr get(const std::string& theName) const;

  // Names of the available styles
  std::vector<std::string> names() const;

 private:
  std::filesystem::path itsDirectory;
  mutable std::mutex itsMutex;
  mutable std::map<std::string, StylePtr> itsStyles;
};

}  // namespace OSM
}  // namespace Engine
}  // namespace SmartMet
