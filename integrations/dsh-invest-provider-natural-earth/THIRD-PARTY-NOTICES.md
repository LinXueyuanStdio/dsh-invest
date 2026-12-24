# 第三方声明 / Third-Party Notices

## 数据来源

本包分发的国界数据来自 **Natural Earth** 的 1:110m Admin 0 Countries 数据集：

- 官网：<https://www.naturalearthdata.com/downloads/110m-cultural-vectors/110m-admin-0-countries/>
- 上游仓库：<https://github.com/nvkelso/natural-earth-vector>
- 许可：Public Domain（<https://www.naturalearthdata.com/about/terms-of-use/>）

Natural Earth 的数据属于 public domain，本包保留来源说明。本包对原始文件做了坐标四舍五入、
字段裁剪与 ISO3 对齐，属于修改后的派生边界；完整原文件请从上游获取。

本包与 Natural Earth、World Bank Group 没有隶属或合作关系。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT。本包也是 MIT；`dsh-invest` 只作为 `peerDependencies` 引用，
不随本包分发。
