const catalog = require("../shared/digital-catalog.json");

const formats = Object.fromEntries(
  Object.entries(catalog.types).map(([type, descriptor]) => [type, descriptor.allowedExtensions])
);

module.exports = {
  formats,
  categories: catalog.categories,
  types: catalog.types,
  previewFormats: catalog.previewFormats,
  limits: catalog.limits,
};
