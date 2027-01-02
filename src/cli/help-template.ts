// The help of `template` and its commands (help.ts).
import { AUTO_INSTALL_OPTION, CONFIG_OPTION, DATA_OPTIONS } from "./help-options.ts";

export const TEMPLATE = `Usage: {name} template <command> [options]

Makes a template of your own: a folder with the look of your reports, such as colours, logo
and layout. Without one, reports print in {name}'s own look.

Commands:
  new <name>          Write the smallest template: your colours and your logo.
  example [name]      Write a finished template to start from, such as a company design.
  preview <template>  Print a sample report with a template, to look at it.
  check <template>    Say what is wrong in a template's files, or that it can be used.

Options:
  -h, --help          Show this help, or a command's with "{command} template <command> --help".`;

const DIR_OPTION = `  --dir <folder>      Write the template's folder into this folder, which is made when it is
                      missing. Default: the current folder.`;

export const TEMPLATE_NEW = `Usage: {name} template new <name> [options]

Writes the smallest template of your own as a folder of this name: design.json with the first
colours, and a placeholder for your logo. It says what to run next, and never replaces a file.

Options:
${DIR_OPTION}
  --json              Write the names of the files and the next command as one JSON object,
                      and an error as one JSON object to standard error.
  -h, --help          Show this help.

Example:
  {command} template new acme`;

export const TEMPLATE_EXAMPLE = `Usage: {name} template example [name] [options]

Writes an example template as a folder, to look at and to change. Without a name, it writes
company, a finished company design. An example that extends another brings that one too; a
folder that is there stays as it is. It never replaces a file.

Options:
  --list              Name every example template and what it shows; write nothing.
${DIR_OPTION}
  --json              Write the names of the files and the next command as one JSON object,
                      and an error as one JSON object to standard error.
  -h, --help          Show this help.

Examples:
  {command} template example
  {command} template example customer`;

const TEMPLATE_OR_FOLDER = `<template> is a template's folder, by its path or its name here, or the
name of a template that the setting templates.dir or the program brings. A template's folder
here wins over the same name there, but not over a built-in template's; the output says
which folder was read.`;

export const TEMPLATE_PREVIEW = `Usage: {name} template preview <template> [request] [options]

Prints a sample report with a template, to look at it: a cover, text, a table, key figures,
charts, a diagram and a landscape page. With a request, it prints that one. It replaces the
preview before, and no other file. ${TEMPLATE_OR_FOLDER}

Options:
  -o, --output <file> Write the PDF to this file, "-" for standard output. Default:
                      <template>-preview.pdf in the current folder, or beside the
                      template's folder when you are in it.
${DATA_OPTIONS}
${AUTO_INSTALL_OPTION}
${CONFIG_OPTION}
  --json              Write the name of the PDF and the next command as one JSON object, and
                      an error, or the warnings, as one JSON object to standard error.
  -h, --help          Show this help.

Examples:
  {command} template preview acme
  {command} template preview acme report.json`;

export const TEMPLATE_CHECK = `Usage: {name} template check <template> [options]

Lists the problems in the files of a template, each with its file and its place, or says that
it can be used. It also names a font that no PDF embeds, with those there are, and warns of
names of design tokens that do not exist. Of layout.css, it checks the pictures and the names
of the tokens, not the rest of the CSS. It prints no PDF.

${TEMPLATE_OR_FOLDER}

Options:
${CONFIG_OPTION}
  --json              Write the answer as one JSON object, {"valid":true} with the template's
                      name and its "warnings" when it has any, and an error as one JSON
                      object to standard error.
  -h, --help          Show this help.

Example:
  {command} template check acme`;
