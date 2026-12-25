// Lets the planted file go on only under the number that is looked for.
if (process.pid !== Number(process.env.WANTED)) process.exit(0);
