package nl.talesbymoonlight.tillitalk;

import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.android.billingclient.api.*;
import java.util.*;

@CapacitorPlugin(name="TilliBilling")
public class TilliBilling extends Plugin implements PurchasesUpdatedListener {
    private static final String PRODUCT="tillitalk_level1";
    private BillingClient client;
    private PluginCall buying;
    private android.content.SharedPreferences prefs;
    @Override public void load() {
        prefs=getContext().getSharedPreferences("tilli_billing",0);
        client=BillingClient.newBuilder(getContext()).setListener(this)
          .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build()).build();
    }
    private JSObject state(String message) {
        JSObject o=new JSObject(); o.put("owned",prefs.getBoolean("owned",false)); o.put("message",message); return o;
    }
    private void connect(PluginCall call,Runnable action) {
        if(client.isReady()){action.run();return;}
        client.startConnection(new BillingClientStateListener(){
            public void onBillingSetupFinished(BillingResult r){if(r.getResponseCode()==0)action.run();else call.resolve(state("Google Play is unavailable. Try again online."));}
            public void onBillingServiceDisconnected(){}
        });
    }
    @PluginMethod public void cached(PluginCall call){call.resolve(state(""));}
    private void reconcile(PluginCall call) {
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),(r,list)->{
            if(r.getResponseCode()!=0){call.resolve(state("Could not check purchases. Try again online."));return;}
            for(Purchase p:list){if(!p.getProducts().contains(PRODUCT))continue;
                if(p.getPurchaseState()==Purchase.PurchaseState.PURCHASED){
                    if(p.isAcknowledged()){prefs.edit().putBoolean("owned",true).apply();call.resolve(state("Level 1 unlocked."));return;}
                    client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),a->{
                        if(a.getResponseCode()==0){prefs.edit().putBoolean("owned",true).apply();call.resolve(state("Level 1 unlocked."));}
                        else call.resolve(state("Purchase confirmation incomplete. Please restore purchases."));
                    });return;
                }
                if(p.getPurchaseState()==Purchase.PurchaseState.PENDING){prefs.edit().putBoolean("owned",false).apply();call.resolve(state("Payment pending. Try restoring after payment completes."));return;}
            }
            prefs.edit().putBoolean("owned",false).apply();call.resolve(state("No Level 1 purchase found."));
        });
    }
    @PluginMethod public void restore(PluginCall call){connect(call,()->reconcile(call));}
    @PluginMethod public void buy(PluginCall call){connect(call,()->{
        QueryProductDetailsParams.Product product=QueryProductDetailsParams.Product.newBuilder().setProductId(PRODUCT).setProductType(BillingClient.ProductType.INAPP).build();
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(Collections.singletonList(product)).build(),(r,result)->{
            if(r.getResponseCode()!=0||result.getProductDetailsList().isEmpty()){call.resolve(state("Level 1 is not available for purchase yet."));return;}
            ProductDetails details=result.getProductDetailsList().get(0);
            ProductDetails.OneTimePurchaseOfferDetails offer=details.getOneTimePurchaseOfferDetails();
            if(offer==null){call.resolve(state("No purchase option available."));return;}
            BillingFlowParams.ProductDetailsParams.Builder item=BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(details);
            if(offer.getOfferToken()!=null&&!offer.getOfferToken().isEmpty())item.setOfferToken(offer.getOfferToken());
            getActivity().runOnUiThread(()->{
                if(buying!=null){call.resolve(state("A purchase is already in progress."));return;}
                buying=call;
                BillingResult launch=client.launchBillingFlow(getActivity(),BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(item.build())).build());
                if(launch.getResponseCode()!=0){buying=null;if(launch.getResponseCode()==BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED)reconcile(call);else call.resolve(state("Could not open Google Play purchase."));}
            });
        });
    });}
    @Override public void onPurchasesUpdated(BillingResult r,List<Purchase> purchases){
        PluginCall call=buying;buying=null;
        if(call==null)return;
        if(r.getResponseCode()==0||r.getResponseCode()==BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED)reconcile(call);
        else call.resolve(state(r.getResponseCode()==BillingClient.BillingResponseCode.USER_CANCELED?"Purchase cancelled.":"Purchase not completed."));
    }
}
