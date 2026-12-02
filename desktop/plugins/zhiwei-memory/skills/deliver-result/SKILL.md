---
name: deliver-result
description: Use when an internal member wants to produce a document or other work result from an authorized local file and company decisions, save it locally, and share the finished output with the team.
---

读取成员选定的本机文件。用苇记的 recall 查询相关业务记忆，用 read_memory 核对状态和出处。区分待定和已确认事项；缺少依据时保留待核对项。

把成果保存为独立的新文件，沿用成员指定的路径和格式。正文写明采用的决定及其出处。检查文件可打开之后，用 Node.js 24 运行本技能目录下的 `../../scripts/results.mjs save <成果的绝对路径>`。只提交最终成果。成员要求仅保存在本机时跳过共享步骤。

向成员报告本机成果路径。有 Drive 回执时附上链接。显示「待同步」或「待补传」时说明本机已保存及服务报告的原因。要重试积压成果，运行同一脚本的 `sync` 命令。

脚本输出 pending-connector 且当前 Google Drive 工具可用时，先确认能够查询目标文件夹，再运行 `claim <成果 ID>`。如果返回 upload，调用 Google Drive 的 upload_file，按返回的 file、name 和 folder 指定快照、文件名和目标目录。如果返回 find-existing，分页查找目标文件夹下同名文件。只有首次取得 upload 的会话可以创建文件。上传响应中断后通过查找恢复；没有查到时保留待核对状态。

用 get_file_metadata 查询 id、name、parents、md5Checksum、trashed 字段。把返回的元数据写到临时 UTF-8 JSON 文件，运行 `ack <成果 ID> <元数据文件路径>` 以核对原始快照、保存回执并返回链接。工作目录和临时文件只放非凭证数据。

连接器可能返回 title 和 parent_ids；分别映射为 name 和 parents。省略 md5Checksum 时，通过 fetch 下载云端原始文件，计算其字节 MD5 后填写。保留服务返回的 trashed 状态。明确知道本次调用没有发出、或 Drive 已明确拒绝创建时，使用 `release-unsent <成果 ID> <本次 lease>`，随后重新 claim。超时或响应丢失时先查找并核对已有文件，保持原领取状态。
