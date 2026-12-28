export interface RdDeviceDetails {
  baseUrl: string;
  rdStatus: string;
  rdInfo: string;
  infoPath: string;
  capturePath: string;
  dpId: string;
  rdsId: string;
  rdsVer: string;
  dc: string;
  mi: string;
  srno: string;
  vendor: 'Mantra' | 'Morpho' | 'L1 Device';
  additionalParams: Record<string, string>;
}

export interface RdCaptureResult {
  success: boolean;
  errCode: string;
  errInfo: string;
  qScore: string;
  nmPoints: string;
  fTypeUsed: '2' | '0';
  pidDigest: string;
  device: RdDeviceDetails;
}

function xhrRdCall(
  method: 'RDSERVICE' | 'DEVICEINFO' | 'CAPTURE',
  url: string,
  body?: string,
  timeoutMs = 3000
): Promise<{ ok: boolean; status: number; text: string }> {
  return new Promise((resolve) => {
    try {
      const xhr = new XMLHttpRequest();
      xhr.open(method, url, true);
      xhr.timeout = timeoutMs;
      if (body !== undefined) {
        xhr.setRequestHeader('Content-Type', 'text/xml; charset=utf-8');
      }
      xhr.onload = () => {
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          text: xhr.responseText || '',
        });
      };
      xhr.onerror = () => resolve({ ok: false, status: 0, text: '' });
      xhr.ontimeout = () => resolve({ ok: false, status: 0, text: '' });
      xhr.send(body ?? null);
    } catch {
      resolve({ ok: false, status: 0, text: '' });
    }
  });
}

function detectVendor(dpId: string, mi: string, rdInfo: string): 'Mantra' | 'Morpho' | 'L1 Device' {
  const blob = `${dpId} ${mi} ${rdInfo}`.toLowerCase();
  if (blob.includes('mantra') || blob.includes('mfs') || blob.includes('msipl') || blob.includes('mar')) {
    return 'Mantra';
  }
  if (blob.includes('morpho') || blob.includes('idemia') || blob.includes('mso') || blob.includes('scl')) {
    return 'Morpho';
  }
  return 'L1 Device';
}

function parseXmlDoc(xml: string): Document | null {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'text/xml');
    if (doc.querySelector('parsererror')) return null;
    return doc;
  } catch {
    return null;
  }
}

function extractDeviceInfoFields(
  xmlText: string,
  base: {
    baseUrl: string;
    rdStatus: string;
    rdInfo: string;
    infoPath: string;
    capturePath: string;
  }
): RdDeviceDetails {
  const doc = parseXmlDoc(xmlText);
  const di = doc?.querySelector('DeviceInfo');
  const dpId = di?.getAttribute('dpId') || '';
  const rdsId = di?.getAttribute('rdsId') || '';
  const rdsVer = di?.getAttribute('rdsVer') || '';
  const dc = di?.getAttribute('dc') || '';
  const mi = di?.getAttribute('mi') || '';

  const additionalParams: Record<string, string> = {};
  doc?.querySelectorAll('Param').forEach((p) => {
    const name = p.getAttribute('name') || '';
    const value = p.getAttribute('value') || '';
    if (name) additionalParams[name] = value;
  });

  let srno = '';
  for (const [k, v] of Object.entries(additionalParams)) {
    const kl = k.toLowerCase();
    if (
      (kl === 'srno' || kl === 'serialnumber' || kl === 'serial_number' || kl === 'device_serial' || kl === 'serial') &&
      v.trim()
    ) {
      srno = v.trim();
      break;
    }
  }
  if (!srno && dc) {
    srno = dc;
  }

  return {
    ...base,
    dpId,
    rdsId,
    rdsVer,
    dc,
    mi,
    srno,
    vendor: detectVendor(dpId, mi, base.rdInfo),
    additionalParams,
  };
}

async function computeShortDigest(input: string): Promise<string> {
  try {
    if (window.crypto?.subtle && input) {
      const enc = new TextEncoder().encode(input);
      const buf = await window.crypto.subtle.digest('SHA-256', enc);
      const hex = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return hex.slice(0, 24).toUpperCase();
    }
  } catch {
    // fallback
  }
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = ((h << 5) - h + input.charCodeAt(i)) | 0;
  }
  return `PID-${Math.abs(h).toString(16).toUpperCase()}`;
}

export async function discoverRdService(): Promise<{
  found: boolean;
  readyDevice: RdDeviceDetails | null;
  notReadyDevice: RdDeviceDetails | null;
  checkedPorts: string[];
}> {
  const ports = [11100, 11101, 11102, 11103, 11104, 11105];
  const isHttpsPage = window.location.protocol === 'https:';
  const schemes = isHttpsPage ? ['https', 'http'] : ['http', 'https'];
  const hosts = ['127.0.0.1', 'localhost'];
  const checkedPorts: string[] = [];

  const candidates: string[] = [];
  for (const scheme of schemes) {
    for (const host of hosts) {
      for (const port of ports) {
        if (host === 'localhost' && port > 11102) continue;
        candidates.push(`${scheme}://${host}:${port}`);
      }
    }
  }

  let readyDevice: RdDeviceDetails | null = null;
  let notReadyDevice: RdDeviceDetails | null = null;

  const probeEndpoint = async (baseUrl: string): Promise<RdDeviceDetails | null> => {
    checkedPorts.push(baseUrl);
    const res = await xhrRdCall('RDSERVICE', `${baseUrl}/`, undefined, 2600);
    if (!res.ok || !res.text.includes('RDService')) return null;

    const doc = parseXmlDoc(res.text);
    const rdEl = doc?.querySelector('RDService');
    if (!rdEl) return null;

    const rdStatus = (rdEl.getAttribute('status') || 'UNKNOWN').toUpperCase();
    const rdInfo = rdEl.getAttribute('info') || 'Biometric RD Service';

    let infoPath = '/rd/info';
    let capturePath = '/rd/capture';
    doc?.querySelectorAll('Interface').forEach((iface) => {
      const id = (iface.getAttribute('id') || '').toUpperCase();
      const path = iface.getAttribute('path') || '';
      if (!path) return;
      if (id === 'DEVICEINFO' || path.toLowerCase().includes('info')) infoPath = path.startsWith('/') ? path : `/${path}`;
      if (id === 'CAPTURE' || path.toLowerCase().includes('capture')) capturePath = path.startsWith('/') ? path : `/${path}`;
    });

    const infoUrl = `${baseUrl}${infoPath}`;
    const infoRes = await xhrRdCall('DEVICEINFO', infoUrl, undefined, 2800);
    if (infoRes.ok && infoRes.text.includes('DeviceInfo')) {
      return extractDeviceInfoFields(infoRes.text, {
        baseUrl,
        rdStatus,
        rdInfo,
        infoPath,
        capturePath,
      });
    }

    return {
      baseUrl,
      rdStatus,
      rdInfo,
      infoPath,
      capturePath,
      dpId: '',
      rdsId: '',
      rdsVer: '',
      dc: '',
      mi: '',
      srno: '',
      vendor: detectVendor('', '', rdInfo),
      additionalParams: {},
    };
  };

  // Probe ports cleanly in two fast batches
  const batch1 = await Promise.all(candidates.slice(0, 8).map(probeEndpoint));
  for (const d of batch1) {
    if (!d) continue;
    if (d.rdStatus === 'READY' && !readyDevice) readyDevice = d;
    else if (!notReadyDevice) notReadyDevice = d;
  }

  if (!readyDevice) {
    const batch2 = await Promise.all(candidates.slice(8).map(probeEndpoint));
    for (const d of batch2) {
      if (!d) continue;
      if (d.rdStatus === 'READY' && !readyDevice) readyDevice = d;
      else if (!notReadyDevice) notReadyDevice = d;
    }
  }

  return {
    found: Boolean(readyDevice || notReadyDevice),
    readyDevice,
    notReadyDevice,
    checkedPorts,
  };
}

function buildPidOptionsXml(fType: '2' | '0'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<PidOptions ver="1.0">
  <Opts fCount="1" fType="${fType}" iCount="0" pCount="0" pgCount="2" format="0" pidVer="2.0" timeout="20000" otp="" env="P" />
  <CustOpts></CustOpts>
</PidOptions>`;
}

export async function captureRdFinger(device: RdDeviceDetails): Promise<RdCaptureResult> {
  const captureUrl = `${device.baseUrl}${device.capturePath || '/rd/capture'}`;

  let fTypeUsed: '2' | '0' = '2';
  let res = await xhrRdCall('CAPTURE', captureUrl, buildPidOptionsXml('2'), 25000);

  const parseCapture = (xml: string) => {
    const doc = parseXmlDoc(xml);
    const respEl = doc?.querySelector('Resp');
    const errCode = respEl?.getAttribute('errCode') ?? '999';
    const errInfo = respEl?.getAttribute('errInfo') ?? 'No response from RD Service';
    const qScore = respEl?.getAttribute('qScore') ?? '';
    const nmPoints = respEl?.getAttribute('nmPoints') ?? '';
    const dataText = doc?.querySelector('Data')?.textContent || '';
    const hmacText = doc?.querySelector('Hmac')?.textContent || '';
    const updatedDevice = xml.includes('DeviceInfo')
      ? extractDeviceInfoFields(xml, device)
      : device;
    return { errCode, errInfo, qScore, nmPoints, dataText, hmacText, updatedDevice };
  };

  if (!res.ok || !res.text) {
    return {
      success: false,
      errCode: 'CONN',
      errInfo:
        'Localhost RD Service did not respond to CAPTURE. Ensure Mantra/Morpho L1 RD Service is running and device light is ready.',
      qScore: '',
      nmPoints: '',
      fTypeUsed,
      pidDigest: '',
      device,
    };
  }

  let parsed = parseCapture(res.text);

  // If device is L0 or rejects fType=2, auto-fallback cleanly to fType=0
  if (
    parsed.errCode !== '0' &&
    (/740|730|720|710|999/.test(parsed.errCode) ||
      /ftype|not supported|invalid/i.test(parsed.errInfo))
  ) {
    fTypeUsed = '0';
    res = await xhrRdCall('CAPTURE', captureUrl, buildPidOptionsXml('0'), 25000);
    if (res.ok && res.text) {
      parsed = parseCapture(res.text);
    }
  }

  const pidDigest = await computeShortDigest(
    `${parsed.hmacText}|${parsed.dataText.slice(0, 64)}|${parsed.updatedDevice.srno}`
  );

  return {
    success: parsed.errCode === '0',
    errCode: parsed.errCode,
    errInfo: parsed.errInfo,
    qScore: parsed.qScore,
    nmPoints: parsed.nmPoints,
    fTypeUsed,
    pidDigest,
    device: parsed.updatedDevice,
  };
}
