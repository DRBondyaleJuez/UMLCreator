# Project brief: Diagram Studio

> Source: "Diagram Studio: Prompt, Primer & Roadmap", section 1. The examples document it refers to is
> the course PDF _Introducción a UML_ (BIG school, Módulo 1), summarised in
> [reference/uml-examples.md](reference/uml-examples.md).

## Context

I build software projects with Claude Code and sometimes lose track of how a project fits together. I want a tool that turns a project into clear, good-looking diagrams that both I and an AI agent can create, read and edit.

## Goal

Build a diagramming tool for explaining and understanding codebases, with two equal ways in:

1. Human UI: a web app where I create, edit, arrange, animate, save and export diagrams.
2. Agent interface: a way for Claude (Claude Code and Claude chat) to create and edit the same diagrams, look at the result, and export it.

## Diagram types

Support the diagrams in the examples document. At minimum:

- UML structural: class, object, component, package, deployment
- UML behavioral: use case, activity, sequence, state machine
- Software docs: C4 (context, container, component), entity-relationship, flowchart, dependency graph, timeline/Gantt, mind map

The examples document shows five of these (use case, process/flowchart, sequence, class, component) and compares four similar tools (Mermaid, draw.io, PlantUML, Lucidchart).

## Core rule: diagrams are code

- Each diagram is one plain-text file that lives in my project repository and is versioned with git.
- That file is the single source of truth. The editor, the agent interface and every export read and write the same file.
- Edits must give small, readable git diffs: stable IDs, a fixed key order, and meaning stored apart from layout.
- A diagram file from any repo can be opened in the tool and shown with full styling and animation.

## Human UI

- Infinite canvas with fast pan and zoom (mouse, trackpad, keyboard), fit-to-screen and a minimap.
- A shape palette per diagram type, an inspector panel for properties, and text editing on the canvas.
- Automatic layout, plus manual positioning with snapping and alignment guides.
- A visual language where colour, shade, shape and line style encode what each element is, with a legend, plus light and dark themes.
- Optional animation: step-by-step reveal, path highlighting, flow along edges, presentation mode.
- Split view: the canvas next to the diagram's source text, kept in sync.
- Undo/redo, keyboard shortcuts, autosave.

## Agent interface

- An MCP server, and/or a CLI with a Claude Code skill, with tools to create, read, modify, validate, lay out, render and export diagrams.
- The agent can render a diagram to an image to check its own work.
- When the agent changes a file, the open editor updates live.

## Outputs

- The source file, for git.
- Static images: SVG (primary) and PNG, for project docs or as AI context. The SVG should embed the source so it can be reopened and edited.
- Interactive: a self-contained HTML file, plus an embeddable viewer (iframe or web component) for docs sites, READMEs and sharing online.

## Constraints

- Open on the tech stack (decided: see [roadmap.md](roadmap.md) section "Stack").
- Prefer open-source dependencies with permissive licenses.
- Local first; online publishing later.
- I'm learning, so explain each new term the first time it appears.
