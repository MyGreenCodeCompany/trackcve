import { describe, expect, it } from 'vitest';
import {
  cycleOf,
  detectRuntimes,
  isRuntimeFile,
  lowestAccepted,
  pythonRequirement,
} from './runtimes.js';

describe('lowestAccepted', () => {
  it('retient la plus ancienne version acceptée', () => {
    expect(lowestAccepted('>=18')).toBe('18');
    expect(lowestAccepted('^7.4|^8.0')).toBe('7.4');
    expect(lowestAccepted('>=3.8,<4')).toBe('3.8');
    expect(lowestAccepted('~=3.10')).toBe('3.10');
  });
  it('ignore les bornes supérieures et les exclusions', () => {
    expect(lowestAccepted('<3.12')).toBeNull();
    expect(lowestAccepted('>=3.9,!=3.9.1')).toBe('3.9');
  });
});

describe('cycleOf', () => {
  it('donne la majeure pour Node.js et majeure.mineure ailleurs', () => {
    expect(cycleOf('nodejs', 'v18.17.0')).toBe('18');
    expect(cycleOf('python', '3.8.10')).toBe('3.8');
    expect(cycleOf('python', '3')).toBeNull();
    expect(cycleOf('nodejs', 'lts/hydrogen')).toBeNull();
  });
});

describe('pythonRequirement', () => {
  it('lit requires-python puis la section Poetry', () => {
    expect(pythonRequirement('[project]\nrequires-python = ">=3.9"\n')).toBe('>=3.9');
    expect(
      pythonRequirement('[tool.poetry.dependencies]\npython = "^3.8"\ndjango = "^4"\n[tool.x]\n'),
    ).toBe('^3.8');
    expect(pythonRequirement('[tool.black]\nline-length = 88\n')).toBeNull();
  });
});

describe('detectRuntimes', () => {
  it('lit Dockerfile, fichiers de version et manifestes', () => {
    const files = new Map([
      ['Dockerfile', 'FROM --platform=linux/amd64 node:18-alpine AS build\nFROM nginx:1.27\n'],
      ['api/Dockerfile', 'FROM python:3.8-slim\nARG X\nFROM ${X}\n'],
      ['.nvmrc', 'v20.11.0\n'],
      ['.tool-versions', 'ruby 2.7.8\nterraform 1.6.0\n'],
      ['package.json', '{"engines":{"node":">=16"}}'],
      ['composer.json', '{"require":{"php":"^7.4|^8.0"}}'],
      ['go.mod', 'module x\n\ngo 1.21.0\n'],
    ]);
    const found = detectRuntimes(files).map((r) => `${r.product} ${r.cycle} ${r.sourcePath}`);
    expect(found.sort()).toEqual(
      [
        'nodejs 18 Dockerfile',
        'python 3.8 api/Dockerfile',
        'nodejs 20 .nvmrc',
        'ruby 2.7 .tool-versions',
        'nodejs 16 package.json',
        'php 7.4 composer.json',
        'go 1.21 go.mod',
      ].sort(),
    );
  });

  it('reconnaît les fichiers à télécharger', () => {
    expect(isRuntimeFile('app/Dockerfile.prod')).toBe(true);
    expect(isRuntimeFile('.python-version')).toBe(true);
    expect(isRuntimeFile('README.md')).toBe(false);
  });
});
