sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/odata/v2/ODataModel",
    "sap/m/MessageToast",
    'sap/m/MessagePopover',
    'sap/m/MessagePopoverItem',
    "sap/m/MessageBox"
], function (Controller, JSONModel, ODataModel, MessageToast, MessagePopover, MessagePopoverItem, MessageBox) {
    "use strict";

    let oModel = new JSONModel();
    const oMessageTemplate = new MessagePopoverItem({
        type: '{type}',
        title: '{title}',
        description: '{description}',
        subtitle: '{subtitle}',
        counter: '{counter}'
    });

    let serialNo = [];

    const oMessagePopover = new MessagePopover({
        items: {
            path: '/',
            template: oMessageTemplate
        }
    });

    return Controller.extend("com.stqr.zsalesstoqr.controller.View1", {

        onInit: function () {
            this.oDataModel = new ODataModel("/sap/opu/odata/sap/ZMM_PICKING_SRV/");
            this.getView().setModel(this.oDataModel);

            this.getView().byId('plantInput').focus();

            this.oLocalModel = new JSONModel({ items: [] });
            this.getView().setModel(this.oLocalModel, "local");

            this.oItemModel = new JSONModel({ data: [] });
            this.getView().setModel(this.oItemModel, "item");
        },

        onGetItems: function () {
            const oView = this.getView();
            const lv_ivnum = oView.byId('deliveryInput').getValue();
            const lv_lgnum1 = oView.byId('warehouseInput').getValue();

            if (!lv_ivnum || !lv_lgnum1) {
                MessageToast.show("Please enter Delivery Number and Warehouse.");
                return;
            }

            const oFilters = [
                new sap.ui.model.Filter("vbeln", sap.ui.model.FilterOperator.EQ, lv_ivnum),
                new sap.ui.model.Filter("lgnum", sap.ui.model.FilterOperator.EQ, lv_lgnum1)
            ];

            const that = this;

            this.oDataModel.read("/itemSet", {
                filters: oFilters,
                success: function (data) {
                    if (data.results.length > 0) {
                        oView.byId("warehouseInput").setValue(data.results[0].lgnum);
                        oView.byId("plantInput").setValue(data.results[0].werks);
                        that.oItemModel.setData({ data: data.results });
                    } else {
                        MessageToast.show("No items found for Delivery Number: " + lv_ivnum);
                        that.oItemModel.setData({ data: [] });
                    }
                },
                error: function (oError) {
                    MessageToast.show("Error fetching items.");
                    console.error(oError);
                }
            });
        },

        onPost: function () {
            const oView = this.getView();
            const oButton = oView.byId("messagePopoverBtn");
            const aItems = this.oItemModel.getProperty("/data") || [];

            const oData = {
                warehouse: oView.byId("warehouseInput").getValue(),
                vbeln: oView.byId("deliveryInput").getValue(),
                navHeaderToItem: aItems,
                navHeaderToLog: [],
                navHeaderToSerial: serialNo
            };

            for (let i = 0; i < aItems.length; i++) {
                if (aItems[i].quan.trim() != aItems[i].scannedQty) {
                    MessageToast.show("Scanned Qty not matched with Actual Qty");
                    return;
                }
                aItems[i].scannedQty = aItems[i].scannedQty + '';
            }

            const that = this;
            const model = new ODataModel("/sap/opu/odata/sap/ZMM_PICKING_SRV");

            model.create("/headerSet", oData, {
                success: function (data) {
                    const aMessages = data.navHeaderToLog.results.map(msg => ({
                        type: msg.msgType === 'E' ? 'Error' : msg.msgType === 'S' ? 'Success' : 'Warning',
                        title: msg.msgDesc,
                        description: msg.msgDesc,
                        counter: 1
                    }));

                    const oModel_e = new JSONModel(aMessages);
                    oMessagePopover.setModel(oModel_e);
                    oMessagePopover.openBy(oButton);

                    if (aMessages.some(m => m.type === 'Success')) {
                        MessageBox.success(aMessages[0].title, {
                            onClose: function () {
                                that.onClear();
                            }
                        });
                    }
                },
                error: function (oError) {
                    MessageToast.show("Error posting inventory.");
                    console.error(oError);
                }
            });
        },

        onClear: function () {
            const oView = this.getView();
            oView.byId("warehouseInput").setValue("");
            oView.byId("plantInput").setValue("");
            oView.byId("deliveryInput").setValue("");
            this.oItemModel.setData({ data: [] });
            serialNo = [];
        },

        filldataQuan: function (oEvent) {
            const sScan = oEvent.getSource().getValue();
            if (!sScan) return;

            const aParts = sScan.split("|");
            const index = oEvent.getSource().getParent().getParent().indexOfItem(oEvent.getSource().getParent());

            if (aParts.length < 4) {
                MessageBox.information("Invalid QR format", {
                    onClose: () => setTimeout(() => oEvent.getSource().focus(), 100)
                });
                oEvent.getSource().setValue("");
                return;
            }

            const [mat, qty, batch, serial] = aParts;
            const aItems = this.oItemModel.getProperty("/data");

            // Check duplicate scan
            if (serialNo.find(s => s.Serial === serial)) {
                MessageToast.show("Packet/Cage QR Already Scanned");
                oEvent.getSource().setValue("");
                setTimeout(() => oEvent.getSource().focus(), 100);
                return;
            }

            const oItem = aItems[index];
            if (oItem && oItem.matnr === mat && oItem.charg === batch) {
                oItem.scannedQty = (Number(oItem.scannedQty || 0) + Number(qty)).toFixed(3);

                // Check if scanned > actual
                if (Number(oItem.scannedQty) > Number(oItem.quan)) {
                    oItem.scannedQty = (Number(oItem.scannedQty) - Number(qty)).toFixed(3);
                    MessageBox.information("Scanned Qty is more than Actual Qty", {
                        onClose: () => setTimeout(() => oEvent.getSource().focus(), 100)
                    });
                } else {
                    serialNo.push({ sno: (serialNo.length + 1).toString(), Serial: serial });
                    if (oItem.scannedQty === oItem.quan) {
                        oEvent.getSource().setEnabled(false);
                    }
                }

                this.oItemModel.setProperty("/data", aItems);
            } else {
                MessageBox.information("Material & Batch not matching with Scanner QR", {
                    onClose: () => setTimeout(() => oEvent.getSource().focus(), 100)
                });
            }

            oEvent.getSource().setValue("");
            setTimeout(() => oEvent.getSource().focus(), 100);
        },

        filldataStore: function (oEvent) {
            const sScan = oEvent.getSource().getValue();
            if (!sScan) return;

            const aParts = sScan.split("|");
            const index = oEvent.getSource().getParent().getParent().indexOfItem(oEvent.getSource().getParent());
            const aItems = this.oItemModel.getProperty("/data");

            if (aItems[index]) {
                aItems[index].stType = aParts[2];
                aItems[index].stSection = aParts[3];
                aItems[index].stBin = aParts[4];
                this.oItemModel.setProperty("/data", aItems);
            }

            oEvent.getSource().setValue("");
        }

    });
});
