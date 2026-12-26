// Which graphics chip the browser is using. A page can't see a second chip that the browser isn't using.
const NAMES = { intel: 'Intel graphics', nvidia: 'NVIDIA graphics', amd: 'AMD graphics', apple: 'Apple graphics', qualcomm: 'Qualcomm graphics', arm: 'Arm graphics' };

/** The chip's full name, such as "Intel Iris Xe Graphics", which only WebGL gives. */
function fullName(vendor) {
  try {
    const gl = document.createElement('canvas').getContext('webgl'), about = gl?.getExtension('WEBGL_debug_renderer_info'), text = about ? gl.getParameter(about.UNMASKED_RENDERER_WEBGL) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    const name = (/^ANGLE \([^,]*, (?:ANGLE Metal Renderer: )?([^,]*)/.exec(text)?.[1] ?? '').replace(/\((?:R|TM|C)\)/gi, '').replace(/\(0x\w+\)| Direct3D.*$|\/.*$/g, '').replace(/\s+/g, ' ').trim();
    return name.toLowerCase().includes(vendor) ? name : '';
  } catch { return '' }
}

export function describeChip(adapter) {
  const mobile = navigator.userAgentData?.mobile ?? (/Android|iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1)), webkit = /^Apple/.test(navigator.vendor);
  const vendor = (adapter?.info?.vendor ?? '').toLowerCase(), kind = (adapter?.info?.architecture ?? '').toLowerCase(), name = vendor in NAMES ? fullName(vendor) || NAMES[vendor] : '';
  // Intel's separate cards have "hp" in their design's name; AMD's are told apart by the product name.
  const shared = (vendor === 'intel' && !/hp/.test(kind)) || (vendor === 'amd' && /^AMD Radeon(?: \w+)? Graphics$/i.test(name) && !/ (?:RX|PRO) /i.test(name));
  const dedicated = vendor === 'nvidia' || (vendor === 'intel' && !shared) || (vendor === 'amd' && / RX /i.test(name));
  return { name, shared, dedicated, maybeFaster: shared && !mobile && /Win/.test(navigator.platform), risky: mobile || webkit };
}
