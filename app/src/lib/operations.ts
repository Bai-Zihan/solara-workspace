import type { OperationTool } from "../types";

export const operationTools: { id: OperationTool; title: string; description: string; icon: "network" | "settings" | "disk" | "code"; keywords: string }[] = [
  { id: "ports", title: "端口与占用", description: "查找端口对应的程序，处理自己的占用进程", icon: "network", keywords: "ports port network 端口 占用 网络 监听 连接" },
  { id: "services", title: "服务管理", description: "查看状态、启停服务和读取日志", icon: "settings", keywords: "services service systemctl journal logs 服务 启动 停止 重启 开机 日志" },
  { id: "storage", title: "磁盘与空间", description: "按大小查看文件夹占用，定位需要整理的位置", icon: "disk", keywords: "storage disk space du df 磁盘 空间 占用 存储 大文件 清理" },
  { id: "projects", title: "项目运行", description: "选择项目和运行项，启动任务并查看输出", icon: "code", keywords: "projects project run npm python node script 项目 运行 开发 构建 测试 脚本" }
];

export function findOperations(query: string) {
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return operationTools.filter(item => tokens.every(token => `${item.title} ${item.description} ${item.keywords}`.toLowerCase().includes(token)));
}
