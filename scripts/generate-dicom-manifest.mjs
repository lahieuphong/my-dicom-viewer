#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import dcmjs from 'dcmjs';

const rootDir = process.cwd();
const publicDir = path.join(rootDir, 'public');

// `--input <folder under public/>` and `--output <file>` build a manifest for
// another folder, such as the CDP fixtures; the defaults build the app's.
function readPathOption(name, fallback) {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? undefined : process.argv[index + 1];
  return value ? path.resolve(rootDir, value) : fallback;
}

const dicomDir = readPathOption('--input', path.join(publicDir, 'dicoms'));
const outputPath = readPathOption('--output', path.join(publicDir, 'dicom-manifest.json'));
const publicPath = path.relative(publicDir, dicomDir);
if (publicPath.startsWith('..') || path.isAbsolute(publicPath)) {
  throw new Error(`--input must be a folder under public/, got ${dicomDir}.`);
}
const urlPrefix = `/${publicPath.split(path.sep).map(encodeURIComponent).join('/')}`;

function safeString(value, fallback = '-') {
  if (value == null) return fallback;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value);
    return text === '' ? fallback : text;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
}

function formatPersonName(personName) {
  if (!personName) return '-';
  if (typeof personName === 'string') return personName;

  if (Array.isArray(personName)) {
    return personName.map(formatPersonName).filter(Boolean).join('\\') || '-';
  }

  if (typeof personName === 'object') {
    if ('Alphabetic' in personName || 'Ideographic' in personName || 'Phonetic' in personName) {
      const parts = [personName.Alphabetic, personName.Ideographic, personName.Phonetic]
        .filter(Boolean)
        .map(String);
      return parts.length ? parts.join('\\') : '-';
    }

    if ('Value' in personName && Array.isArray(personName.Value)) {
      return formatPersonName(personName.Value[0]);
    }

    const values = Object.values(personName).filter(
      (value) => typeof value === 'string' || typeof value === 'number'
    );
    if (values.length) return values.join('\\');
  }

  return '-';
}

function addModality(set, modality) {
  if (!modality) return;
  String(modality)
    .split(/\\|,/)
    .map((item) => item.trim())
    .filter(Boolean)
    .forEach((item) => set.add(item));
}

function collectCandidateFiles(directory = dicomDir) {
  if (!fs.existsSync(directory)) return [];

  const ignoredNames = new Set(['desktop.ini', 'thumbs.db']);
  const entries = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        !entry.name.startsWith('.') &&
        !ignoredNames.has(entry.name.toLowerCase())
    )
    .sort((left, right) =>
      left.name.localeCompare(right.name, undefined, { numeric: true })
    );

  return entries.flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) return collectCandidateFiles(absolutePath);
    if (!entry.isFile()) return [];

    return [path.relative(dicomDir, absolutePath).split(path.sep).join('/')];
  });
}

function readNumberArray(value, length) {
  const values = (Array.isArray(value) ? value : [value]).map(Number);
  return values.length === length && values.every(Number.isFinite)
    ? values
    : undefined;
}

// Patient-space geometry lets the viewer place a slice before its file is
// loaded (Image Slice Sync across series), like DICOMweb instance metadata.
function readInstanceGeometry(dataset) {
  const imagePositionPatient = readNumberArray(dataset.ImagePositionPatient, 3);
  const imageOrientationPatient = readNumberArray(dataset.ImageOrientationPatient, 6);
  const frameOfReferenceUID = safeString(dataset.FrameOfReferenceUID, '');
  return {
    ...(imagePositionPatient && { imagePositionPatient }),
    ...(imageOrientationPatient && { imageOrientationPatient }),
    ...(frameOfReferenceUID && { frameOfReferenceUID }),
  };
}

function parseDataset(relativePath) {
  const filePath = path.join(dicomDir, ...relativePath.split('/'));

  try {
    const buffer = fs.readFileSync(filePath);
    const dicomMessage = dcmjs.data.DicomMessage.readFile(new Uint8Array(buffer));
    return dcmjs.data.DicomMetaDictionary.naturalizeDataset(dicomMessage.dict || {});
  } catch {
    return null;
  }
}

function toPublicDicomUrl(relativePath) {
  const encodedPath = relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');

  return `${urlPrefix}/${encodedPath}`;
}

function buildManifest() {
  if (!fs.existsSync(dicomDir)) {
    return { studies: [], candidateCount: 0, skippedCount: 0 };
  }

  const relativePaths = collectCandidateFiles();
  const studiesMap = new Map();
  let skippedCount = 0;

  for (const relativePath of relativePaths) {
    const dataset = parseDataset(relativePath);
    if (!dataset) {
      skippedCount += 1;
      continue;
    }

    const studyInstanceUID = safeString(
      dataset.StudyInstanceUID,
      `no-study-${relativePath}`
    );
    const seriesInstanceUID = safeString(
      dataset.SeriesInstanceUID,
      `no-series-${relativePath}`
    );
    const modality = safeString(dataset.Modality, '');

    if (!studiesMap.has(studyInstanceUID)) {
      studiesMap.set(studyInstanceUID, {
        studyInstanceUID,
        patientName: formatPersonName(dataset.PatientName),
        patientId: safeString(dataset.PatientID),
        studyDate: safeString(dataset.StudyDate),
        studyTime: safeString(dataset.StudyTime, ''),
        studyDescription: safeString(dataset.StudyDescription),
        accessionNumber: safeString(dataset.AccessionNumber),
        modalitiesInStudySet: new Set(),
        series: new Map(),
      });
    }

    const study = studiesMap.get(studyInstanceUID);
    addModality(study.modalitiesInStudySet, modality);

    if (!study.series.has(seriesInstanceUID)) {
      study.series.set(seriesInstanceUID, {
        seriesInstanceUID,
        seriesDescription: safeString(dataset.SeriesDescription),
        seriesNumber: safeString(dataset.SeriesNumber, ''),
        seriesModality: modality,
        instances: [],
      });
    }

    study.series.get(seriesInstanceUID).instances.push({
      sopInstanceUID: safeString(dataset.SOPInstanceUID, relativePath),
      instanceNumber: dataset.InstanceNumber == null ? null : Number(dataset.InstanceNumber),
      url: toPublicDicomUrl(relativePath),
      filename: relativePath,
      ...readInstanceGeometry(dataset),
    });
  }

  const studies = Array.from(studiesMap.values()).map((study) => {
    const series = Array.from(study.series.values()).map((item) => {
      item.instances.sort((a, b) => {
        const left = Number.isFinite(a.instanceNumber) ? Number(a.instanceNumber) : Infinity;
        const right = Number.isFinite(b.instanceNumber) ? Number(b.instanceNumber) : Infinity;
        return left - right;
      });

      return {
        seriesInstanceUID: item.seriesInstanceUID,
        seriesDescription: item.seriesDescription,
        seriesNumber: item.seriesNumber,
        seriesModality: item.seriesModality,
        seriesRelatedInstanceCount: String(item.instances.length),
        instances: item.instances,
      };
    });

    const imageCount = series.reduce(
      (total, item) => total + (Number(item.seriesRelatedInstanceCount) || 0),
      0
    );
    const modalities = Array.from(study.modalitiesInStudySet);

    return {
      studyInstanceUID: study.studyInstanceUID,
      patientName: study.patientName,
      patientId: study.patientId,
      studyDate: study.studyDate,
      studyTime: study.studyTime,
      studyDescription: study.studyDescription,
      accessionNumber: study.accessionNumber,
      modalitiesInStudy: modalities.length ? modalities.join('\\') : '-',
      seriesCount: series.length,
      imageCount,
      series,
    };
  });

  return {
    studies,
    candidateCount: relativePaths.length,
    skippedCount,
  };
}

const { studies, candidateCount, skippedCount } = buildManifest();
const instanceCount = studies.reduce((total, study) => total + study.imageCount, 0);
const payload = {
  generatedAt: new Date().toISOString(),
  source: path.relative(rootDir, dicomDir).split(path.sep).join('/'),
  studyCount: studies.length,
  instanceCount,
  studies,
};

fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(
  `Generated ${path.relative(rootDir, outputPath)} (${studies.length} studies, ${instanceCount} instances; scanned ${candidateCount}, skipped ${skippedCount}).`
);
