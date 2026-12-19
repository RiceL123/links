// The per-frame message from useLiquidGlass.js to liquidGlassRenderer.js: one Float32Array.
/** frame layout: header, then LAYERS × (uv mat3 + alpha), then GLASS-sized records */
export const FRAME = {
  HEADER: 5, // device width, device height, viewport css width, height, glass count
  LAYERS: 4,
  UV: 5, // offset of the 4 row-major mat3s
  ALPHA: 5 + 36, // offset of the 4 layer opacities
  GLASS_START: 5 + 36 + 4,
  // per glass: rect(4) fwd(9) inv(9) size(2) radius bezel thick ior maxDisp disp opacity (7) look(3)
  GLASS: 34,
}
