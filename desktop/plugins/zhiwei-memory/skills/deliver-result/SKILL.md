---
name: deliver-result
description: Use when an internal member wants to produce a document or other work result from an authorized local file and company decisions, save it locally, and share the finished output with the team.
---

读取成员选定的本机文件。用苇记的 recall 查询相关业务记忆，用 read_memory 核对状态和出处。区分待定和已确认事项；缺少依据时保留待核对项。

把成果保存为独立的新文件，沿用成员指定的路径和格式。正文写明采用的决定及其出处。检查文件可打开之后，用 Node.js 24 运行本技能目录下的 `../../scripts/results.mjs save <成果的绝对路径>`。只提交最终成果。成员要求仅保存在本机时跳过共享步骤。

向成员报告本机成果路径。有 Drive 回执时附上链接。显示「待同步」或「待补传」时说明本机已保存及服务报告的原因。要重试积压成果，运行同一脚本的 `sync` 命令。
