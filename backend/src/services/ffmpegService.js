const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const bundledFfmpegPath = require('ffmpeg-static');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');
const CONVERTED_DIR = path.join(UPLOADS_DIR, 'converted');

const normalizePath = (rawPath) => rawPath.replace(/\\/g, '/');

class ConversionCancelledError extends Error {
  constructor(message, details = null) {
    super(message);
    this.name = 'ConversionCancelledError';
    this.details = details;
  }
}

const configureFfmpeg = () => {
  const resolveConfiguredPath = (rawPath) => {
    if (!rawPath) {
      return null;
    }

    return path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(BACKEND_ROOT, rawPath);
  };

  const findSystemFfmpegPath = () => {
    const pathEntries = String(process.env.PATH || '')
      .split(path.delimiter)
      .map((entry) => entry.trim())
      .filter(Boolean);

    const executableSuffixes = process.platform === 'win32'
      ? ['', ...String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';')]
      : [''];

    const pathCandidates = pathEntries.flatMap((directoryPath) =>
      executableSuffixes.map((suffix) => path.join(directoryPath, `ffmpeg${suffix}`))
    );

    const windowsFallbackCandidates = process.platform === 'win32'
      ? [
          'C:\\ffmpeg\\bin\\ffmpeg.exe',
          process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'ffmpeg', 'bin', 'ffmpeg.exe') : null,
          process.env['ProgramFiles(x86)']
            ? path.join(process.env['ProgramFiles(x86)'], 'ffmpeg', 'bin', 'ffmpeg.exe')
            : null
        ].filter(Boolean)
      : [];

    return [...pathCandidates, ...windowsFallbackCandidates]
      .find((candidatePath) => fs.existsSync(candidatePath)) || null;
  };

  const describeSystemLookup = () => {
    if (process.platform === 'win32') {
      return 'system PATH / common Windows install locations';
    }

    return 'system PATH';
  };

  const candidatePaths = [
    {
      label: 'FFMPEG_PATH',
      path: resolveConfiguredPath(process.env.FFMPEG_PATH)
    },
    {
      label: 'FFMPEG_BIN',
      path: resolveConfiguredPath(process.env.FFMPEG_BIN)
    },
    {
      label: 'ffmpeg-static',
      path: bundledFfmpegPath
    },
    {
      label: describeSystemLookup(),
      path: findSystemFfmpegPath()
    }
  ];

  const selectedCandidate = candidatePaths.find((candidate) => candidate.path && fs.existsSync(candidate.path));

  if (!selectedCandidate) {
    const attemptedLocations = candidatePaths
      .filter((candidate) => candidate.path)
      .map((candidate) => `${candidate.label}: ${candidate.path}`)
      .join('\n');

    throw new Error(
      [
        '[FFmpeg] Unable to locate a working FFmpeg executable.',
        attemptedLocations ? `Checked locations:\n${attemptedLocations}` : 'No FFmpeg paths were configured or discovered.',
        'Install FFmpeg locally, ensure it is on PATH, or set FFMPEG_PATH in backend/.env.'
      ].join('\n')
    );
  }

  ffmpeg.setFfmpegPath(selectedCandidate.path);
  console.log(`[FFmpeg] Using executable from ${selectedCandidate.label}: ${selectedCandidate.path}`);
};

configureFfmpeg();

const toAbsolutePath = (rawPath) => {
  if (path.isAbsolute(rawPath)) {
    return rawPath;
  }

  return path.join(BACKEND_ROOT, rawPath);
};

const ensureInputFileExists = async (absoluteInputPath) => {
  try {
    await fs.promises.access(absoluteInputPath, fs.constants.F_OK | fs.constants.R_OK);
  } catch (error) {
    throw new Error(`Input file not found or not readable: ${absoluteInputPath}`);
  }
};

const toRelativePath = (absolutePath) =>
  normalizePath(path.relative(BACKEND_ROOT, absolutePath));

const normalizeOutputBaseName = (rawValue) => {
  const fallbackBaseName = `video-${Date.now()}`;
  const parsedName = path.parse(String(rawValue || '').trim()).name;
  const safeName = parsedName.replace(/[^a-zA-Z0-9-_]/g, '');

  return safeName || fallbackBaseName;
};

const resolveConversionOptions = (optionsOrProgress, maybeProgress) => {
  if (typeof optionsOrProgress === 'function') {
    return {
      outputBaseName: null,
      onProgress: optionsOrProgress
    };
  }

  if (
    typeof optionsOrProgress === 'string' ||
    typeof optionsOrProgress === 'number'
  ) {
    return {
      outputBaseName: String(optionsOrProgress),
      onProgress: typeof maybeProgress === 'function' ? maybeProgress : null
    };
  }

  const options = optionsOrProgress && typeof optionsOrProgress === 'object'
    ? optionsOrProgress
    : {};

  return {
    outputBaseName: options.outputBaseName || options.videoId || null,
    onProgress: typeof options.onProgress === 'function' ? options.onProgress : null
  };
};

const removePartialOutput = async (absoluteOutputPath) => {
  try {
    await fs.promises.rm(absoluteOutputPath, { force: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[FFmpeg] Failed to remove partial output ${absoluteOutputPath}: ${message}`);
  }
};

const createMp4Conversion = (inputFilePath, optionsOrProgress, maybeProgress) => {
  if (!inputFilePath) {
    throw new Error('Input file path is required.');
  }

  const { outputBaseName, onProgress } = resolveConversionOptions(optionsOrProgress, maybeProgress);
  const absoluteInputPath = toAbsolutePath(inputFilePath);
  const outputFileName = `${normalizeOutputBaseName(outputBaseName)}.mp4`;
  const absoluteOutputPath = path.join(CONVERTED_DIR, outputFileName);
  const relativeOutputPath = toRelativePath(absoluteOutputPath);

  let cancelRequested = false;
  let killIssued = false;
  let hasSettled = false;
  let resolveCancellation = null;
  let rejectCancellation = null;
  let issueKill = () => {};

  const cancellationPromise = new Promise((resolve, reject) => {
    resolveCancellation = resolve;
    rejectCancellation = reject;
  });

  const conversionPromise = (async () => {
    await ensureInputFileExists(absoluteInputPath);
    await fs.promises.mkdir(CONVERTED_DIR, { recursive: true });

    console.log('[FFmpeg] Starting conversion to MP4');
    console.log(`[FFmpeg] Input path: ${absoluteInputPath}`);
    console.log(`[FFmpeg] Output path: ${absoluteOutputPath}`);

    return new Promise((resolve, reject) => {
      const ffmpegLogBuffer = [];
      let ffmpegCommand = 'unavailable';

      const finalizeCancellation = async (originalError) => {
        await removePartialOutput(absoluteOutputPath);

        const details = [
          'FFmpeg conversion cancelled by user.',
          `Input path: ${absoluteInputPath}`,
          `Output path: ${absoluteOutputPath}`,
          `Command: ${ffmpegCommand}`,
          originalError ? `Original error: ${originalError instanceof Error ? originalError.message : String(originalError)}` : ''
        ]
          .filter(Boolean)
          .join('\n');

        resolveCancellation({
          cancelled: true,
          relativeOutputPath,
          absoluteOutputPath
        });
        reject(new ConversionCancelledError(details, {
          inputPath: absoluteInputPath,
          outputPath: absoluteOutputPath,
          command: ffmpegCommand
        }));
      };

      const command = ffmpeg(absoluteInputPath)
        .output(absoluteOutputPath)
        .videoCodec('libx264')
        .audioCodec('aac')
        .format('mp4')
        .outputOptions(['-preset medium', '-movflags +faststart', '-y']);

      issueKill = () => {
        if (hasSettled || killIssued || !cancelRequested || !command.ffmpegProc) {
          return;
        }

        killIssued = true;
        try {
          command.kill('SIGKILL');
        } catch (error) {
          const cancellationError = error instanceof Error ? error : new Error(String(error));
          rejectCancellation(cancellationError);
          reject(cancellationError);
        }
      };

      command
        .on('start', (commandLine) => {
          ffmpegCommand = commandLine;
          console.log(`[FFmpeg] Command: ${commandLine}`);

          if (cancelRequested) {
            issueKill();
          }
        })
        .on('progress', (progressPayload) => {
          if (cancelRequested) {
            return;
          }

          if (typeof progressPayload?.percent !== 'number' || Number.isNaN(progressPayload.percent)) {
            return;
          }

          const percent = Math.max(0, Math.min(100, Math.round(progressPayload.percent)));
          console.log(`[FFmpeg] Progress: ${percent}%`);

          if (typeof onProgress === 'function') {
            onProgress(percent);
          }
        })
        .on('stderr', (line) => {
          ffmpegLogBuffer.push(line);
          if (ffmpegLogBuffer.length > 200) {
            ffmpegLogBuffer.shift();
          }
          console.log(`[FFmpeg][stderr] ${line}`);
        })
        .on('end', async () => {
          if (hasSettled) {
            return;
          }

          hasSettled = true;

          if (cancelRequested) {
            await finalizeCancellation();
            return;
          }

          if (typeof onProgress === 'function') {
            onProgress(100);
          }
          console.log('[FFmpeg] Conversion completed');
          resolve(relativeOutputPath);
        })
        .on('error', async (error, stdout, stderr) => {
          if (hasSettled) {
            return;
          }

          hasSettled = true;

          if (cancelRequested) {
            await finalizeCancellation(error);
            return;
          }

          const stack = error instanceof Error ? error.stack : String(error);
          console.error('[FFmpeg] Conversion failed with stack:', stack);

          const stderrTail = ffmpegLogBuffer.slice(-25).join('\n');
          const details = [
            'FFmpeg conversion failed.',
            `Input path: ${absoluteInputPath}`,
            `Output path: ${absoluteOutputPath}`,
            `Command: ${ffmpegCommand}`,
            stderrTail ? `FFmpeg logs (tail):\n${stderrTail}` : 'FFmpeg logs: no stderr captured.',
            stdout ? `FFmpeg stdout:\n${stdout}` : '',
            stderr ? `FFmpeg stderr:\n${stderr}` : '',
            `Original error: ${error instanceof Error ? error.message : String(error)}`
          ]
            .filter(Boolean)
            .join('\n');

          reject(new Error(details));
        });

      command.run();

      if (cancelRequested) {
        issueKill();
      }
    });
  })();

  return {
    promise: conversionPromise,
    cancel: async () => {
      if (hasSettled) {
        return {
          cancelled: false,
          alreadyFinished: true,
          relativeOutputPath,
          absoluteOutputPath
        };
      }

      cancelRequested = true;
      issueKill();
      return cancellationPromise;
    },
    absoluteInputPath,
    absoluteOutputPath,
    relativeOutputPath
  };
};

const convertToMp4 = async (inputFilePath, optionsOrProgress, maybeProgress) => {
  const conversion = createMp4Conversion(inputFilePath, optionsOrProgress, maybeProgress);
  return conversion.promise;
};

module.exports = { convertToMp4, createMp4Conversion, ConversionCancelledError };
