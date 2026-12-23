import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileC } from '../../src/utils/c-expression';

export const hasGcc = spawnSync('gcc', ['--version']).status === 0;

/** Each expression is compared on ranges of this length, starting at these values of t */
const RANGE_LENGTH = 5000;
const RANGE_STARTS = [0, 100_000, 20_000_000, 2_000_000_000];

export interface Comparison {
  /** Ranges with the same samples */
  same: number;
  /** Ranges left out because C does not define the result, such as a division by zero */
  undefinedInC: number;
  differences: string[];
}

function toFunction(source: string, index: number): string {
  const compiled = compileC(source);
  if (!compiled.ok) throw new Error(`${source}\n${compiled.message}`);

  const variables = [...compiled.js.matchAll(/^let v_(\w+)=0;$/gm)].map((match) => match[1]);
  const declaration = variables.length > 0 ? `static int ${variables.join(', ')};` : '';
  const expression = source.trim().replace(/;$/, '');
  // On its own line because it can end with a comment
  const body = `(int t) { ${declaration} return (int)(\n${expression}\n); }`;
  // The sanitizer changes the order in which gcc computes the operands. So the samples come from
  // a function without it.
  return `int checked${index}${body}\n__attribute__((no_sanitize("undefined"))) int f${index}${body}`;
}

// Prints, for each range of each expression, its samples then 1. In case of undefined behavior,
// the sanitizer stops the child process, and the range is filled with 0.
function toProgram(sources: string[]): string {
  return `
#include <math.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/wait.h>
#include <unistd.h>
${sources.map((source, i) => toFunction(source, i)).join('\n')}
int (*functions[])(int) = { ${sources.map((_, i) => `f${i}`).join(', ')} };
int (*checked[])(int) = { ${sources.map((_, i) => `checked${i}`).join(', ')} };
int starts[] = { ${RANGE_STARTS.join(', ')} };
unsigned char range[${RANGE_LENGTH + 1}];
// Without this, the system saves a report for each stopped process, which takes minutes on CI
void stop(int signal) { _exit(1); }
int main(void) {
  signal(SIGILL, stop);
  signal(SIGTRAP, stop);
  signal(SIGFPE, stop);
  for (int f = 0; f < ${sources.length}; f++) {
    for (int s = 0; s < ${RANGE_STARTS.length}; s++) {
      pid_t child = fork();
      if (child < 0) return 1;
      if (child == 0) {
        for (int i = 0; i < ${RANGE_LENGTH}; i++) {
          checked[f](starts[s] + i);
          range[i] = functions[f](starts[s] + i);
        }
        range[${RANGE_LENGTH}] = 1;
        _exit(write(1, range, sizeof range) != sizeof range);
      }
      int status;
      waitpid(child, &status, 0);
      if (status != 0) {
        memset(range, 0, sizeof range);
        if (write(1, range, sizeof range) != sizeof range) return 1;
      }
    }
  }
  return 0;
}
`;
}

/** Fails if gcc refuses one of the expressions, which must all be accepted by compileC */
export function compareWithGcc(sources: string[]): Comparison {
  const directory = mkdtempSync(join(tmpdir(), 'c-mode-'));
  try {
    const program = join(directory, 'program');
    writeFileSync(`${program}.c`, toProgram(sources));
    const gcc = spawnSync(
      'gcc',
      [
        '-w',
        '-O0',
        '-fwrapv',
        '-fsanitize=bounds,shift-exponent,integer-divide-by-zero,float-cast-overflow',
        '-fsanitize-undefined-trap-on-error',
        `${program}.c`,
        '-o',
        program,
        '-lm',
      ],
      { encoding: 'utf8' },
    );
    if (gcc.status !== 0) {
      throw new Error(
        `gcc refuses an expression accepted in C mode:\n${gcc.stderr.slice(0, 3000)}`,
      );
    }

    const { status, stdout } = spawnSync(program, { maxBuffer: 2 ** 30 });
    const blockLength = RANGE_LENGTH + 1;
    if (status !== 0 || stdout.length !== sources.length * RANGE_STARTS.length * blockLength) {
      throw new Error('The program compiled by gcc failed.');
    }

    const result: Comparison = { same: 0, undefinedInC: 0, differences: [] };
    sources.forEach((source, i) => {
      const compiled = compileC(source);
      if (!compiled.ok) throw new Error(`${source}\n${compiled.message}`);

      RANGE_STARTS.forEach((start, j) => {
        const offset = (i * RANGE_STARTS.length + j) * blockLength;
        if (stdout[offset + RANGE_LENGTH] === 0) {
          result.undefinedInC += 1;
          return;
        }
        const sample = new Function(compiled.js)();
        for (let k = 0; k < RANGE_LENGTH; k += 1) {
          const actual = sample(start + k);
          const expected = stdout[offset + k];
          if (actual !== expected) {
            result.differences.push(
              `${source}  (t=${start + k}: ${actual} instead of ${expected})`,
            );
            return;
          }
        }
        result.same += 1;
      });
    });
    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
