import { parseArgs } from 'util';
import { commands, run } from './commands.mjs';

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'mcp') {
    await import('./mcp.mjs');
  } else if (!command || command === 'help' || command === '--help') {
    for (const [key, [description]] of Object.entries(commands)) console.log(key, description);
    console.log('mcp Start the stdio MCP server.');
  } else {
    if (!Object.hasOwn(commands, command)) throw new Error('Run steam.mjs help to list commands.');
    const [, schema, required] = commands[command];
    const options = {};
    const keys = {};
    for (const [key, rule] of Object.entries(schema)) {
      const flag = key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
      options[flag] = { type: rule.type === 'boolean' ? 'boolean' : 'string' };
      keys[flag] = key;
    }
    const { positionals, values } = parseArgs({ args, allowPositionals: true, allowNegative: true, options });
    const input = {};
    for (const [flag, value] of Object.entries(values)) input[keys[flag]] = value;
    if (positionals.length) {
      const key = required?.[0] ?? 'query';
      if (input[key] != null || !schema[key]) throw new Error('Unexpected positional argument.');
      input[key] = positionals.join(' ');
    }
    for (const key of Object.keys(input)) {
      if (['integer', 'number'].includes(schema[key].type)) input[key] = Number(input[key]);
    }
    const data = await run(command, input);
    if (command === 'claim') {
      console.log(data.receipt);
      if (data.image) console.log(`![Game artwork](${data.image})`);
    } else console.log(JSON.stringify(data));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
