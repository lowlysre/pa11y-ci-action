import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import * as exec from '@actions/exec';

function parseAllowScripts(stdout) {
	const value = stdout.trim();
	if (!value || value === 'undefined' || value === 'null') {
		return null;
	}
	if (value.startsWith('allow-scripts')) {
		const match = value.match(/^allow-scripts\s*(?:=|\s)\s*(.+)$/);
		if (!match) {
			return null;
		}
		return parseAllowScripts(match[1]);
	}
	if (value.startsWith('[') && value.endsWith(']')) {
		try {
			const parsed = JSON.parse(value);
			if (Array.isArray(parsed)) {
				return parsed.length ? parsed.join(',') : null;
			}
		} catch {}
	}
	if (/^["'].*["']$/.test(value)) {
		return value.slice(1, -1) || null;
	}
	return value;
}

async function getNpmMajor(getExecOutput, directory) {
	const result = await getExecOutput('npm', ['--version'], {
		cwd: directory,
		ignoreReturnCode: true,
		silent: true
	});
	const major = Number.parseInt((result.stdout || '').trim().split('.')[0], 10);
	return Number.isFinite(major) ? major : 0;
}

export async function installPa11yCi(version, {
	execute = exec.exec,
	getExecOutput = exec.getExecOutput,
	tempDirectory = process.env.RUNNER_TEMP || os.tmpdir(),
	nodeVersion = process.versions.node
} = {}) {
	if (Number(nodeVersion.split('.')[0]) < 22) {
		throw new Error(`pa11y-ci-action requires Node.js 22 or newer; found ${nodeVersion}. Run actions/setup-node before this action.`);
	}
	if (!version?.trim()) {
		throw new Error('pa11y-ci-version must not be empty');
	}
	const directory = fs.mkdtempSync(path.join(tempDirectory, 'pa11y-ci-action-runtime-'));
	const manifest = path.join(directory, 'package.json');
	fs.writeFileSync(manifest, JSON.stringify({private: true, dependencies: {'pa11y-ci': version}}));
	const npmMajor = await getNpmMajor(getExecOutput, directory);
	let installError;
	if (npmMajor >= 11) {
		const allowScriptsResult = await getExecOutput('npm', ['config', 'get', 'allow-scripts'], {
			cwd: directory,
			ignoreReturnCode: true,
			silent: true
		});
		const originalAllowScripts = parseAllowScripts(allowScriptsResult.stdout || '');
		await execute('npm', ['config', 'set', 'allow-scripts=puppeteer', '--location=project'], {cwd: directory});
		try {
			await execute('npm', [
				'install', '--prefix', directory, '--omit=dev', '--ignore-scripts=false',
				'--no-audit', '--no-fund', '--no-save', '--package-lock=false', '--loglevel=error'
			], {cwd: directory});
		} catch (error) {
			installError = error;
		}
		try {
			if (originalAllowScripts) {
				await execute('npm', [
					'config', 'set', `allow-scripts=${originalAllowScripts}`, '--location=project'
				], {cwd: directory});
			} else {
				await execute('npm', ['config', 'delete', 'allow-scripts', '--location=project'], {cwd: directory});
			}
		} catch (error) {
			if (installError) {
				throw new AggregateError(
					[installError, error],
					`pa11y-ci installation failed and npm allow-scripts could not be restored: ${installError.message}; ${error.message}`
				);
			}
			throw error;
		}
	} else {
		try {
			await execute('npm', [
				'install', '--prefix', directory, '--omit=dev', '--ignore-scripts=false',
				'--no-audit', '--no-fund', '--no-save', '--package-lock=false', '--loglevel=error'
			], {cwd: directory});
		} catch (error) {
			installError = error;
		}
	}
	if (installError) {
		throw installError;
	}
	return createRequire(manifest).resolve('pa11y-ci/bin/pa11y-ci.js');
}
