import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {installPa11yCi} from '../../src/lib/install.js';

test('installPa11yCi uses a fresh production dependency manifest for every invocation', async t => {
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pa11y-ci-install-test-'));
	t.after(() => fs.rmSync(tempDirectory, {recursive: true, force: true}));
	const directories = [];
	const execute = async (command, args, {cwd}) => {
		assert.equal(command, 'npm');
		if (args[0] === 'install') {
			assert.ok(args.includes('--omit=dev'));
			assert.ok(args.includes('--ignore-scripts=false'));
			assert.ok(args.includes('--no-save'));
			assert.ok(args.includes('--loglevel=error'));
			assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'))), {
				private: true, dependencies: {'pa11y-ci': '4.1.1'}
			});
			directories.push(cwd);
			const binDirectory = path.join(cwd, 'node_modules', 'pa11y-ci', 'bin');
			fs.mkdirSync(binDirectory, {recursive: true});
			fs.writeFileSync(path.join(binDirectory, 'pa11y-ci.js'), '');
		}
	};
	const getExecOutput = async (command, args) => ({
		exitCode: 0,
		stdout: args[0] === '--version' ? '12.0.0' : '',
		stderr: ''
	});
	for (let index = 0; index < 2; index++) {
		const binary = await installPa11yCi('4.1.1', {tempDirectory, execute, getExecOutput});
		assert.ok(fs.existsSync(binary));
	}
	assert.notEqual(directories[0], directories[1]);
});

test('installPa11yCi rejects unsupported Node versions before installing', async () => {
	await assert.rejects(installPa11yCi('4.1.1', {nodeVersion: '20.19.0'}), /requires Node.js 22/);
	await assert.rejects(installPa11yCi(''), /must not be empty/);
});

test('installPa11yCi propagates installation failures', async t => {
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pa11y-ci-install-test-'));
	t.after(() => fs.rmSync(tempDirectory, {recursive: true, force: true}));
	const calls = [];
	await assert.rejects(installPa11yCi('4.1.1', {
		tempDirectory,
		getExecOutput: async (command, args) => ({
			exitCode: 0,
			stdout: args[0] === '--version' ? '12.0.0' : '',
			stderr: ''
		}),
		execute: async (command, args) => {
			calls.push({command, args});
			if (args[0] === 'install') {
				throw new Error('npm failed');
			}
		}
	}), /npm failed/);
	assert.deepEqual(calls.map(call => call.args), [
		['config', 'set', 'allow-scripts=puppeteer', '--location=project'],
		[
			'install', '--prefix', calls[1].args[2], '--omit=dev', '--ignore-scripts=false',
			'--no-audit', '--no-fund', '--no-save', '--package-lock=false', '--loglevel=error'
		],
		['config', 'delete', 'allow-scripts', '--location=project']
	]);
});

test('installPa11yCi restores the original allow-scripts setting', async () => {
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pa11y-ci-install-test-'));
	const calls = [];
	const getExecOutput = async (command, args) => ({
		exitCode: 0,
		stdout: args[0] === '--version' ? '12.0.0' : 'puppeteer,sharp',
		stderr: ''
	});
	const execute = async (command, args, {cwd}) => {
		calls.push({command, args});
		if (args[0] === 'install') {
			const binDirectory = path.join(cwd, 'node_modules', 'pa11y-ci', 'bin');
			fs.mkdirSync(binDirectory, {recursive: true});
			fs.writeFileSync(path.join(cwd, 'node_modules', 'pa11y-ci', 'bin', 'pa11y-ci.js'), '');
		}
	};
	await installPa11yCi('4.1.1', {tempDirectory, execute, getExecOutput});
	assert.deepEqual(calls.map(call => call.args), [
		['config', 'set', 'allow-scripts=puppeteer', '--location=project'],
		[
			'install', '--prefix', calls[1].args[2], '--omit=dev', '--ignore-scripts=false',
			'--no-audit', '--no-fund', '--no-save', '--package-lock=false', '--loglevel=error'
		],
		['config', 'set', 'allow-scripts=puppeteer,sharp', '--location=project']
	]);
	fs.rmSync(tempDirectory, {recursive: true, force: true});
});

test('installPa11yCi skips allow-scripts on npm 10', async () => {
	const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'pa11y-ci-install-test-'));
	const calls = [];
	const getExecOutput = async () => ({exitCode: 0, stdout: '10.9.9', stderr: ''});
	const execute = async (command, args, {cwd}) => {
		calls.push({command, args});
		if (args[0] === 'install') {
			const binDirectory = path.join(cwd, 'node_modules', 'pa11y-ci', 'bin');
			fs.mkdirSync(binDirectory, {recursive: true});
			fs.writeFileSync(path.join(cwd, 'node_modules', 'pa11y-ci', 'bin', 'pa11y-ci.js'), '');
		}
	};
	await installPa11yCi('4.1.1', {tempDirectory, execute, getExecOutput});
	assert.deepEqual(calls.map(call => call.args), [
		[
			'install', '--prefix', calls[0].args[2], '--omit=dev', '--ignore-scripts=false',
			'--no-audit', '--no-fund', '--no-save', '--package-lock=false', '--loglevel=error'
		]
	]);
	fs.rmSync(tempDirectory, {recursive: true, force: true});
});
