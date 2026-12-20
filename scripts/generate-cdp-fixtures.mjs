#!/usr/bin/env node
// Writes the synthetic study the CDP regressions need beyond the demo data:
//
//   Wide 512x256        a non-square MR series (fit of a rotated image)
//   Frame A / Frame B   two MR series in different frames of reference
//                       (Image Slice Sync across frames)
//   CDP fixture report  a measurement SR (TID 1500) already in the study,
//                       with a Length on Frame A images 1 and 4
//   CDP fixture follow-up       an SR series holding two copies of the report
//   CDP fixture broken report   the report referring to an image the study
//                               does not have, so the viewer cannot show it
//   CDP fixture unsupported report  the report under another template than
//                               TID 1500, which the viewer does not open
//
// The SR (scripts/fixtures/cdp-fixture-report.dcm) was exported once by the
// viewer itself (the sr-workflow steps run on this study), then labelled.
// It refers to Frame A by the fixed UIDs below: export it again if they change.
// The other SR series are copies of it with new UIDs.
//
// Files go to public/cdp-fixtures/ (gitignored) with their own manifest; the
// app reads that manifest only when DICOM_FIXTURE_MANIFEST names it, which
// the CDP runner does for the `next dev` it starts.
//
//   node scripts/generate-cdp-fixtures.mjs

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dcmjs from 'dcmjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixturesDir = path.join(projectRoot, 'public', 'cdp-fixtures');
const dicomDir = path.join(fixturesDir, 'dicoms');
export const FIXTURE_MANIFEST = 'public/cdp-fixtures/dicom-manifest.json';
export const FIXTURE_STUDY_UID = '2.25.81726354017263540172635401726354';

const MR_IMAGE_STORAGE = '1.2.840.10008.5.1.4.1.1.4';
const EXPLICIT_VR_LITTLE_ENDIAN = '1.2.840.10008.1.2.1';
const uid = (suffix) => `2.25.8172635401726354017263540${suffix}`;
const REPORT_FIXTURE = path.join(projectRoot, 'scripts', 'fixtures', 'cdp-fixture-report.dcm');
const MISSING_IMAGE_UID = uid('900001');
const REPORT_COPIES = [
  { number: 1001, description: 'CDP fixture follow-up', instances: 2 },
  {
    number: 1002,
    description: 'CDP fixture broken report',
    instances: 1,
    // Frame A image 4 is not in the study as far as this report is concerned.
    replaceReference: [uid('20004'), MISSING_IMAGE_UID],
  },
  {
    number: 1003,
    description: 'CDP fixture unsupported report',
    instances: 1,
    templateIdentifier: '9999',
  },
];

const SERIES = [
  {
    number: 1,
    description: 'Wide 512x256',
    frameOfReference: uid('101'),
    columns: 512,
    rows: 256,
    slices: 3,
    firstZ: 0,
  },
  {
    number: 2,
    description: 'Frame A',
    frameOfReference: uid('101'),
    columns: 64,
    rows: 64,
    slices: 24,
    firstZ: 0,
  },
  {
    number: 3,
    description: 'Frame B',
    // Another frame of reference: its positions cannot be compared with
    // Frame A's, which is why they start 100 mm away.
    frameOfReference: uid('102'),
    columns: 64,
    rows: 64,
    slices: 24,
    firstZ: 100,
  },
];
const SLICE_SPACING_MM = 2;
const PIXEL_SPACING_MM = 0.5;

/** A gradient with a bright frame, so window/level and edges are visible. */
function pixelData(columns, rows, slice) {
  const pixels = new Uint16Array(columns * rows);
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const edge = x < 4 || y < 4 || x >= columns - 4 || y >= rows - 4;
      pixels[y * columns + x] = edge
        ? 2000
        : Math.round((x / columns) * 1200 + (y / rows) * 400 + slice * 10);
    }
  }
  return pixels.buffer;
}

function writeInstance(series, slice) {
  const { DicomDict, DicomMetaDictionary } = dcmjs.data;
  const sopInstanceUID = uid(`${series.number}0${String(slice + 1).padStart(3, '0')}`);
  const meta = {
    FileMetaInformationVersion: new Uint8Array([0, 1]).buffer,
    MediaStorageSOPClassUID: MR_IMAGE_STORAGE,
    MediaStorageSOPInstanceUID: sopInstanceUID,
    TransferSyntaxUID: EXPLICIT_VR_LITTLE_ENDIAN,
    ImplementationClassUID: uid('999'),
  };
  const dataset = {
    SOPClassUID: MR_IMAGE_STORAGE,
    SOPInstanceUID: sopInstanceUID,
    StudyInstanceUID: FIXTURE_STUDY_UID,
    SeriesInstanceUID: uid(`${series.number}00`),
    FrameOfReferenceUID: series.frameOfReference,
    PatientName: 'CDP^Fixture',
    PatientID: 'CDP-FIXTURE',
    StudyDate: '20260101',
    StudyTime: '120000',
    StudyDescription: 'CDP fixtures',
    AccessionNumber: 'CDP-FIXTURE',
    Modality: 'MR',
    SeriesDescription: series.description,
    SeriesNumber: series.number,
    InstanceNumber: slice + 1,
    ImagePositionPatient: [0, 0, series.firstZ + slice * SLICE_SPACING_MM],
    ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
    PixelSpacing: [PIXEL_SPACING_MM, PIXEL_SPACING_MM],
    SliceThickness: SLICE_SPACING_MM,
    Rows: series.rows,
    Columns: series.columns,
    SamplesPerPixel: 1,
    PhotometricInterpretation: 'MONOCHROME2',
    BitsAllocated: 16,
    BitsStored: 16,
    HighBit: 15,
    PixelRepresentation: 0,
    WindowCenter: 1000,
    WindowWidth: 2000,
    PixelData: pixelData(series.columns, series.rows, slice),
    _vrMap: { PixelData: 'OW' },
  };
  const dicomDict = new DicomDict(DicomMetaDictionary.denaturalizeDataset(meta));
  dicomDict.dict = DicomMetaDictionary.denaturalizeDataset(dataset);
  const filePath = path.join(
    dicomDir,
    series.description.replace(/\W+/g, '-'),
    `${String(slice + 1).padStart(3, '0')}.dcm`
  );
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(dicomDict.write()));
}

/** Sets string elements of a raw (tag-keyed) DICOM dataset. */
function setRawValues(dict, values) {
  for (const [tag, value] of Object.entries(values)) dict[tag].Value = [value];
}

/** Replaces a referenced SOP Instance UID anywhere in a raw dataset. */
function replaceRawReferences(dict, [from, to]) {
  for (const [tag, element] of Object.entries(dict)) {
    if (element.vr === 'SQ') {
      for (const item of element.Value ?? []) replaceRawReferences(item, [from, to]);
    } else if (tag === '00081155' && element.Value?.[0] === from) {
      element.Value = [to];
    }
  }
}

function writeReportCopy(copy) {
  const { DicomMessage } = dcmjs.data;
  const buffer = fs.readFileSync(REPORT_FIXTURE);
  const directory = path.join(dicomDir, copy.description.replace(/\W+/g, '-'));
  fs.mkdirSync(directory, { recursive: true });
  for (let instance = 1; instance <= copy.instances; instance += 1) {
    const dicomDict = DicomMessage.readFile(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    );
    const sopInstanceUID = uid(`${copy.number}000${instance}`);
    setRawValues(dicomDict.meta, { '00020003': sopInstanceUID });
    setRawValues(dicomDict.dict, {
      '00080018': sopInstanceUID,
      '0020000E': uid(`${copy.number}00`),
      '0008103E': copy.description,
      '00200011': String(copy.number),
      '00200013': String(instance),
    });
    if (copy.replaceReference) replaceRawReferences(dicomDict.dict, copy.replaceReference);
    if (copy.templateIdentifier) {
      // ContentTemplateSequence > TemplateIdentifier
      setRawValues(dicomDict.dict['0040A504'].Value[0], { '0040DB00': copy.templateIdentifier });
    }
    fs.writeFileSync(
      path.join(directory, `${String(instance).padStart(3, '0')}.dcm`),
      Buffer.from(dicomDict.write())
    );
  }
}

export function generateCdpFixtures() {
  fs.rmSync(fixturesDir, { recursive: true, force: true });
  for (const series of SERIES) {
    for (let slice = 0; slice < series.slices; slice += 1) writeInstance(series, slice);
  }
  fs.mkdirSync(path.join(dicomDir, 'Report'), { recursive: true });
  fs.copyFileSync(REPORT_FIXTURE, path.join(dicomDir, 'Report', '001.dcm'));
  for (const copy of REPORT_COPIES) writeReportCopy(copy);
  execFileSync(
    process.execPath,
    [
      path.join(projectRoot, 'scripts', 'generate-dicom-manifest.mjs'),
      '--input',
      path.relative(projectRoot, dicomDir),
      '--output',
      FIXTURE_MANIFEST,
    ],
    { cwd: projectRoot, stdio: 'pipe' }
  );
  return FIXTURE_MANIFEST;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Wrote ${generateCdpFixtures()}.`);
}
