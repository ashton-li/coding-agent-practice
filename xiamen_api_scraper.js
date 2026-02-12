#!/usr/bin/env node

/**
 * 厦门网上房地产API数据获取脚本
 * 直接调用API接口获取预售证信息
 */

const https = require('https');
const http = require('http');
const fs = require('fs');
const { URL } = require('url');

class XiamenRealEstateAPI {
    constructor() {
        this.baseUrl = 'https://fdc.szjj.xm.gov.cn';
        this.apiEndpoint = '/home/Getzslpmx';
    }

    async fetchPresaleData(transactionId) {
        const url = `${this.baseUrl}${this.apiEndpoint}`;
        const postData = `tid=${transactionId}`;

        console.log(`🔍 正在获取预售证数据: ${url}`);
        console.log(`📋 请求参数: ${postData}`);

        return new Promise((resolve, reject) => {
            try {
                const parsedUrl = new URL(url);
                const protocol = parsedUrl.protocol === 'https:' ? https : http;

                const options = {
                    hostname: parsedUrl.hostname,
                    port: parsedUrl.port || (protocol === https ? 443 : 80),
                    path: parsedUrl.pathname,
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                        'Content-Length': Buffer.byteLength(postData),
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    },
                    timeout: 30000
                };

                const req = protocol.request(options, (res) => {
                    let data = '';

                    res.setEncoding('utf8');
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => {
                        console.log(`📊 响应状态: ${res.statusCode}`);
                        try {
                            const response = JSON.parse(data);
                            if (response.result === 1 && response.Body) {
                                const bodyData = JSON.parse(response.Body);
                                resolve(this.formatData(bodyData[0], transactionId, url));
                            } else {
                                reject(new Error('API返回错误数据'));
                            }
                        } catch (error) {
                            reject(error);
                        }
                    });
                });

                req.on('error', (error) => reject(error));
                req.on('timeout', () => {
                    req.destroy();
                    reject(new Error('Request timeout'));
                });

                req.write(postData);
                req.end();
            } catch (error) {
                reject(error);
            }
        });
    }

    formatData(rawData, transactionId, apiUrl) {
        return {
            api_info: {
                url: apiUrl,
                transaction_id: transactionId,
                fetched_at: new Date().toISOString()
            },
            project_info: {
                presale_number: rawData.YSXKZH,           // 预售许可证号
                project_name: rawData.XMMC,               // 项目名称
                project_address: rawData.XMDZ,             // 项目地址
                project_district: rawData.XMDQ,            // 项目地区
                developer_name: rawData.KFSMC,             // 开发商名称
                presale_date: rawData.GETDATE,             // 预售许可证取得日期
                approval_date: rawData.APPROVALDATE,        // 批准日期
                old_data_flag: rawData.OLDFLAG === 1        // 是否旧数据
            },
            housing_data: {
                // 批准数据
                approved_total_units: rawData.PZTS,         // 批准套数
                approved_total_area: rawData.PZMJ,         // 批准面积
                approved_residential_units: rawData.PZZZTS, // 批准住宅套数
                approved_residential_area: rawData.PZZZMJ, // 批准住宅面积

                // 可售数据
                available_total_units: rawData.KSTS,         // 可售套数
                available_total_area: rawData.KSMJ,         // 可售面积
                available_residential_units: rawData.KSZZTS, // 可售住宅套数
                available_residential_area: rawData.KSZZMJ, // 可售住宅面积
            },
            building_list: this.parseBuildingList(rawData.XMMC),
            metadata: {
                description: rawData.DESCRIPTION,
                created_date: rawData.CREATEDATE,
                project_start_date: rawData.PROJECTSTARTDATE,
                project_end_date: rawData.ENDDATE
            }
        };
    }

    parseBuildingList(projectName) {
        // 从项目名称中解析楼栋列表
        // 格式: "2024XP07地块学府锦樾(S1号楼,1号楼,S2号楼,2号楼,3号楼,S3-S5号楼,5号楼,S6号楼,6号楼,S7号楼,8号、S9号楼,9号楼,半地下室)"
        const buildings = [];

        if (projectName.includes('(') && projectName.includes(')')) {
            const start = projectName.indexOf('(') + 1;
            const end = projectName.lastIndexOf(')');
            const buildingsStr = projectName.substring(start, end);

            // 解析楼栋列表
            const buildingEntries = buildingsStr.split('，');
            buildingEntries.forEach(entry => {
                // 处理范围和单个楼栋
                if (entry.includes('-')) {
                    const [start, end] = entry.split('-').map(s => s.trim());
                    const baseName = start.replace(/[0-9]/g, '').replace(/号/g, '').replace(/楼/g, '');
                    const startNum = parseInt(start.match(/\d+/)[0]);
                    const endNum = parseInt(end.match(/\d+/)[0]);

                    for (let i = startNum; i <= endNum; i++) {
                        buildings.push({
                            name: `${i}号楼`,
                            type: '住宅'
                        });
                    }
                } else if (entry.includes('、')) {
                    // 处理多个楼栋组合
                    const parts = entry.split('、');
                    parts.forEach(part => {
                        if (part.trim()) {
                            buildings.push({
                                name: part.trim(),
                                type: part.includes('S') ? '商业' : '住宅'
                            });
                        }
                    });
                } else if (entry.trim()) {
                    // 单个楼栋
                    buildings.push({
                        name: entry.trim(),
                        type: entry.includes('S') ? '商业' : '住宅'
                    });
                }
            });
        }

        return buildings;
    }

    saveToJson(data, filename) {
        try {
            const filePath = `/tmp/${filename}`;
            const jsonString = JSON.stringify(data, null, 2);
            fs.writeFileSync(filePath, jsonString, 'utf8');
            console.log(`✅ 数据已保存到: ${filePath}`);
            console.log(`📊 数据大小: ${(jsonString.length / 1024).toFixed(2)} KB`);
            return filePath;
        } catch (error) {
            console.error('❌ 保存文件失败:', error.message);
            return null;
        }
    }

    generateMarkdownReport(data) {
        let markdown = `# 厦门房地产数据报告\n\n`;
        markdown += `## 📋 基本信息\n\n`;
        markdown += `- **项目名称**: ${data.project_info.project_name}\n`;
        markdown += `- **预售许可证号**: ${data.project_info.presale_number}\n`;
        markdown += `- **开发商**: ${data.project_info.developer_name}\n`;
        markdown += `- **项目地址**: ${data.project_info.project_address}\n`;
        markdown += `- **项目地区**: ${data.project_info.project_district}\n`;
        markdown += `- **预售许可日期**: ${data.project_info.presale_date}\n`;
        markdown += `- **数据获取时间**: ${data.api_info.fetched_at}\n\n`;

        markdown += `## 🏠 住房数据\n\n`;
        markdown += `### 批准数据\n`;
        markdown += `- **批准套数**: ${data.housing_data.approved_total_units} 套\n`;
        markdown += `- **批准面积**: ${data.housing_data.approved_total_area.toFixed(2)} ㎡\n`;
        markdown += `- **批准住宅套数**: ${data.housing_data.approved_residential_units} 套\n`;
        markdown += `- **批准住宅面积**: ${data.housing_data.approved_residential_area.toFixed(2)} ㎡\n\n`;

        markdown += `### 可售数据\n`;
        markdown += `- **可售套数**: ${data.housing_data.available_total_units} 套\n`;
        markdown += `- **可售面积**: ${data.housing_data.available_total_area.toFixed(2)} ㎡\n`;
        markdown += `- **可售住宅套数**: ${data.housing_data.available_residential_units} 套\n`;
        markdown += `- **可售住宅面积**: ${data.housing_data.available_residential_area.toFixed(2)} ㎡\n\n`;

        markdown += `## 🏢 楼栋列表\n\n`;
        markdown += `| 楼栋名称 | 类型 |\n`;
        markdown += `|----------|------|\n`;
        data.building_list.forEach(building => {
            markdown += `| ${building.name} | ${building.type} |\n`;
        });

        return markdown;
    }

    saveMarkdownReport(data, filename) {
        try {
            const filePath = `/tmp/${filename}`;
            fs.writeFileSync(filePath, this.generateMarkdownReport(data), 'utf8');
            console.log(`✅ 报告已保存到: ${filePath}`);
            return filePath;
        } catch (error) {
            console.error('❌ 保存报告失败:', error.message);
            return null;
        }
    }
}

// 主函数
async function main() {
    const api = new XiamenRealEstateAPI();

    console.log('🚀 厦门房地产API数据获取工具\n');

    try {
        // 获取预售证数据
        const presaleData = await api.fetchPresaleData('100005794947');

        if (presaleData) {
            console.log('\n✅ 数据获取成功！\n');
            console.log('📊 基本信息:');
            console.log(`   项目名称: ${presaleData.project_info.project_name}`);
            console.log(`   开发商: ${presaleData.project_info.developer_name}`);
            console.log(`   预售证号: ${presaleData.project_info.presale_number}`);
            console.log(`   楼栋数量: ${presaleData.building_list.length}个`);

            console.log('\n🏠 住房数据:');
            console.log(`   可售套数: ${presaleData.housing_data.available_total_units}套`);
            console.log(`   可售面积: ${presaleData.housing_data.available_total_area.toFixed(2)}㎡`);

            // 保存JSON数据
            const jsonFile = api.saveToJson(presaleData, 'xiamen_presale_data_100005794947.json');

            // 保存Markdown报告
            const mdFile = api.saveMarkdownReport(presaleData, 'xiamen_presale_report_100005794947.md');

            console.log('\n🎉 任务完成！');
            console.log(`\n📁 生成的文件:`);
            console.log(`   1. ${jsonFile}`);
            console.log(`   2. ${mdFile}`);
            console.log(`\n💾 使用以下命令推送到GitHub:`);
            console.log(`   git init`);
            console.log(`   git add ${jsonFile} ${mdFile}`);
            console.log(`   git commit -m "添加厦门房地产数据 - 2026-02-12"`);
            console.log(`   git remote add origin https://github.com/ashton-li/coding-agent-practice.git`);
            console.log(`   git push -u origin main`);

        }
    } catch (error) {
        console.error('💥 程序执行失败:', error.message);
        process.exit(1);
    }
}

// 运行主函数
main();